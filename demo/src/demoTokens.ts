// The demo has no server: /api/tokens answers from memory, so Settings > Account shows the API tokens
// card working (two scopes, one token already made).
type Tok = { id: string; name: string; scopes: string[]; hint: string; created: number; lastUsed: number | null };
const scopes = [
    { id: 'scenes:read', label: 'Read your scenes', hint: 'Names and colors' },
    { id: 'log:write', label: 'Log for you', hint: 'Habits, meals and moods' },
];
const tokens: Tok[] = [
    {
        id: 't1',
        name: 'Beacon',
        scopes: ['scenes:read'],
        hint: 'kitdemo_Xb3k',
        created: Date.now() - 864e5,
        lastUsed: Date.now() - 18e4,
    },
];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

const real = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (!url.pathname.startsWith('/api/tokens')) return real(input, init);
    const method = init?.method ?? 'GET';
    if (method === 'GET') return json({ scopes, tokens });
    if (method === 'DELETE') {
        const id = url.pathname.split('/').pop();
        tokens.splice(
            tokens.findIndex((t) => t.id === id),
            1
        );
        return json({ ok: true });
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { name: string; scopes: string[] };
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(36).padStart(2, '0')).join(
        ''
    );
    const item: Tok = {
        id: crypto.randomUUID(),
        name: body.name,
        scopes: body.scopes,
        hint: `kitdemo_${secret.slice(0, 4)}`,
        created: Date.now(),
        lastUsed: null,
    };
    tokens.unshift(item);
    return json({ token: `kitdemo_${secret}`, item });
};
