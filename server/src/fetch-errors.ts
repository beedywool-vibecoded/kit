// fetch's failures in the words Node uses, under Bun too. Apps show them (a source's "fetch failed",
// a Lock that doesn't answer), and the apps moved from Node to Bun with nothing on screen changing:
// Bun's own messages are longer and differ by cause ("ECONNREFUSED: Unable to connect. Is the
// computer…"). Bun's error stays reachable as `cause`, with its `code`, as Node's undici puts its own.
//   network failure        TypeError('fetch failed')
//   invalid URL            TypeError('Failed to parse URL from <url>')
//   AbortSignal.timeout    DOMException 'TimeoutError', 'The operation was aborted due to timeout'
//   abort() with no reason DOMException 'AbortError', 'This operation was aborted'
// An abort with a reason of its own rejects with that reason, as on Node. Loaded by the kit's
// server entry point; does nothing on Node.

const BUN_TIMEOUT = 'The operation timed out.';
const BUN_ABORT = 'The operation was aborted.';

/** Node's error for what Bun's fetch rejected with (the same error when it isn't one of fetch's). */
export function nodeFetchError(e: unknown, input: unknown): unknown {
    if (e instanceof DOMException || (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))) {
        const err = e as Error;
        if (err.name === 'TimeoutError' && err.message === BUN_TIMEOUT)
            return new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        if (err.name === 'AbortError' && err.message === BUN_ABORT)
            return new DOMException('This operation was aborted', 'AbortError');
        return e;
    }
    // Bun's network failures are TypeErrors, or plain Errors with a code (ERR_PROXY_TUNNEL)
    const code = e instanceof Error ? (e as Error & { code?: unknown }).code : undefined;
    if (!(e instanceof TypeError) && typeof code !== 'string') return e;
    if (code === 'ERR_INVALID_URL') {
        const url = input instanceof Request ? input.url : String(input);
        return new TypeError(`Failed to parse URL from ${url}`, { cause: e });
    }
    return new TypeError('fetch failed', { cause: e });
}

type Fetch = typeof fetch & { nodeErrors?: true };

if ('Bun' in globalThis && !(globalThis.fetch as Fetch).nodeErrors) {
    const bunFetch = globalThis.fetch;
    const wrapped = (async (input: RequestInfo | URL, init?: RequestInit) => {
        try {
            return await bunFetch(input, init);
        } catch (e) {
            throw nodeFetchError(e, input);
        }
    }) as Fetch;
    Object.assign(wrapped, bunFetch, { nodeErrors: true });
    globalThis.fetch = wrapped;
}
