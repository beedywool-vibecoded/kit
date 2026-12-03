// Reading another server's answer without trusting its size: a remote file or a listing could be any
// length, and reading it whole first (arrayBuffer, text, json) would hold all of it in memory before
// anything could say no. The declared length is checked first, then the bytes are counted as they
// come and the transfer is cut as soon as they pass the limit.
import { fail } from '../fail.ts';

const defaultTooBig = () => fail(413, 'This file is too big.', 'too_big');

/** The body of `res`, at most `max` bytes; past that, `tooBig()` is thrown and the transfer cut. */
export async function readCapped(res: Response, max: number, tooBig: () => Error = defaultTooBig): Promise<Buffer> {
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) {
        await res.body?.cancel().catch(() => undefined);
        throw tooBig();
    }
    if (!res.body) return Buffer.alloc(0);
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > max) {
            await reader.cancel().catch(() => undefined);
            throw tooBig();
        }
        parts.push(value);
    }
    return Buffer.concat(parts, size);
}

/** The body of `res` as text, at most `max` bytes. */
export const textCapped = async (res: Response, max: number, tooBig?: () => Error) =>
    (await readCapped(res, max, tooBig)).toString('utf8');

/** The body of `res` parsed as JSON (null when it isn't), at most `max` bytes. */
export async function jsonCapped(res: Response, max: number, tooBig?: () => Error): Promise<unknown> {
    const text = await textCapped(res, max, tooBig);
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return null;
    }
}
