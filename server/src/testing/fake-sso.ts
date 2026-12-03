// A stand-in for BlackLight SSO in tests: discovery, /authorize (a dummy page; with `as=`: signs that user in),
// /token (client_secret_basic + PKCE S256; refresh tokens for offline_access + prompt=consent, rotated, like
// oidc-provider), /userinfo (the user objects as they are now: tests may change them). ID tokens are unsigned,
// which the server accepts as they come from the back channel.
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

/** The client the fake accepts: the app's id (startApp passes it). */
export const CLIENT_ID = 'app';
export const CLIENT_SECRET = 'test-secret';

export interface FakeUser {
    sub: string;
    email: string;
    email_verified: boolean;
    name: string;
    picture?: string;
}

/** `clientId`: the app's id. `photo`: an image file served for every /api/uploads/profile-photos/… URL
 *  (users' `picture` may point there). */
export async function fakeSso(users: Record<string, FakeUser>, opts: { clientId?: string; photo?: string } = {}) {
    const clientId = opts.clientId ?? CLIENT_ID;
    const photo = opts.photo;
    const codes = new Map<
        string,
        { user: FakeUser; nonce: string; challenge: string; redirect: string; offline: boolean }
    >();
    const tokens = new Map<string, FakeUser>();
    const refresh = new Map<string, FakeUser>();
    let issuer = '';
    const server: Server = createServer(async (req, res) => {
        const url = new URL(req.url ?? '/', issuer);
        const json = (status: number, o: unknown) => {
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(o));
        };
        if (photo && url.pathname.startsWith('/api/uploads/profile-photos/')) {
            res.setHeader('Content-Type', 'image/png');
            return res.end(await readFile(photo));
        }
        if (url.pathname === '/.well-known/openid-configuration') {
            return json(200, {
                issuer,
                authorization_endpoint: `${issuer}/authorize`,
                token_endpoint: `${issuer}/token`,
                userinfo_endpoint: `${issuer}/userinfo`,
                end_session_endpoint: `${issuer}/session/end`,
            });
        }
        if (url.pathname === '/authorize') {
            const q = url.searchParams;
            if (!q.has('as')) {
                res.setHeader('Content-Type', 'text/html');
                return res.end('<h1>BlackLight sign-in (fake)</h1>');
            }
            const user = users[q.get('as') ?? ''];
            const back = new URL(q.get('redirect_uri')!);
            back.searchParams.set('state', q.get('state')!);
            if (!user || q.get('client_id') !== clientId || q.get('code_challenge_method') !== 'S256')
                back.searchParams.set('error', 'access_denied');
            else {
                const code = randomBytes(8).toString('hex');
                const offline =
                    (q.get('scope') ?? '').split(' ').includes('offline_access') && q.get('prompt') === 'consent';
                codes.set(code, {
                    user,
                    nonce: q.get('nonce')!,
                    challenge: q.get('code_challenge')!,
                    redirect: q.get('redirect_uri')!,
                    offline,
                });
                back.searchParams.set('code', code);
                back.searchParams.set('iss', issuer);
            }
            res.statusCode = 302;
            res.setHeader('Location', String(back));
            return res.end();
        }
        if (url.pathname === '/token' && req.method === 'POST') {
            let body = '';
            for await (const c of req) body += c;
            const f = new URLSearchParams(body);
            const basic = Buffer.from(
                String(req.headers.authorization ?? '').replace(/^Basic /, ''),
                'base64'
            ).toString();
            if (f.get('grant_type') === 'refresh_token') {
                const user = refresh.get(f.get('refresh_token') ?? '');
                refresh.delete(f.get('refresh_token') ?? ''); // rotated: the old one stops working
                if (basic !== `${clientId}:${CLIENT_SECRET}` || !user) return json(400, { error: 'invalid_grant' });
                const access = randomBytes(8).toString('hex');
                const next = randomBytes(8).toString('hex');
                tokens.set(access, user);
                refresh.set(next, user);
                return json(200, { access_token: access, refresh_token: next, token_type: 'Bearer' });
            }
            const c = codes.get(f.get('code') ?? '');
            codes.delete(f.get('code') ?? '');
            const challenge = createHash('sha256')
                .update(f.get('code_verifier') ?? '')
                .digest('base64url');
            if (
                basic !== `${clientId}:${CLIENT_SECRET}` ||
                !c ||
                c.challenge !== challenge ||
                c.redirect !== f.get('redirect_uri')
            ) {
                return json(400, { error: 'invalid_grant' });
            }
            const access = randomBytes(8).toString('hex');
            tokens.set(access, c.user);
            const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
            const idToken = `${part({ alg: 'none' })}.${part({ iss: issuer, aud: clientId, sub: c.user.sub, nonce: c.nonce, exp: Date.now() / 1000 + 300 })}.`;
            let refreshToken: string | undefined;
            if (c.offline) {
                refreshToken = randomBytes(8).toString('hex');
                refresh.set(refreshToken, c.user);
            }
            return json(200, {
                access_token: access,
                id_token: idToken,
                token_type: 'Bearer',
                refresh_token: refreshToken,
            });
        }
        if (url.pathname === '/userinfo') {
            const user = tokens.get(String(req.headers.authorization ?? '').replace(/^Bearer /, ''));
            return user ? json(200, user) : json(401, { error: 'invalid_token' });
        }
        json(404, {});
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // users' pictures given as a path are on this server
    for (const u of Object.values(users)) if (u.picture?.startsWith('/')) u.picture = issuer + u.picture;
    return { issuer, close: () => server.close(), revokeAll: () => refresh.clear() };
}
