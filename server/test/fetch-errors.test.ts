// Under Bun, fetch fails with Node's messages (apps show them); on Node nothing is wrapped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { nodeFetchError } from '../src/fetch-errors.ts';

const reason = async (p: Promise<unknown>) =>
    p.then(
        () => assert.fail('resolved'),
        (e: unknown) => e as Error
    );
const listen = async (s: Server) => {
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
};

test('a refused connection, a bad URL, a timeout and an abort read as they do on Node', async () => {
    const refused = await reason(fetch('http://127.0.0.1:1/'));
    assert.equal(refused.name, 'TypeError');
    assert.equal(refused.message, 'fetch failed');
    assert.ok(refused.cause, 'the runtime’s own error stays as the cause');

    const bad = await reason(fetch('not a url'));
    assert.equal(bad.name, 'TypeError');
    assert.equal(bad.message, 'Failed to parse URL from not a url');

    const silent = createServer(() => {});
    const url = await listen(silent);
    try {
        const late = await reason(fetch(url, { signal: AbortSignal.timeout(100) }));
        assert.equal(late.name, 'TimeoutError');
        assert.equal(late.message, 'The operation was aborted due to timeout');

        const c = new AbortController();
        setTimeout(() => c.abort(), 50);
        const stopped = await reason(fetch(url, { signal: c.signal }));
        assert.equal(stopped.name, 'AbortError');
        assert.equal(stopped.message, 'This operation was aborted');

        const own = new Error('mine');
        const c2 = new AbortController();
        setTimeout(() => c2.abort(own), 50);
        assert.equal(await reason(fetch(url, { signal: c2.signal })), own);
    } finally {
        silent.closeAllConnections();
        silent.close();
    }
});

test('a connection closed before an answer is "fetch failed" too', async () => {
    const s = createServer((req) => req.socket.destroy());
    const url = await listen(s);
    try {
        const e = await reason(fetch(url, { method: 'POST', body: 'x' }));
        assert.equal(e.message, 'fetch failed');
    } finally {
        s.close();
    }
});

test('an error with a code (a proxy that refuses the tunnel) is a network failure; other errors stay', () => {
    const proxy = Object.assign(new Error('Proxy refused to open a tunnel: 403'), { code: 'ERR_PROXY_TUNNEL' });
    const mapped = nodeFetchError(proxy, 'https://example.com/') as Error;
    assert.equal(mapped.message, 'fetch failed');
    assert.equal(mapped.cause, proxy);
    const plain = new Error('something else');
    assert.equal(nodeFetchError(plain, 'https://example.com/'), plain);
});
