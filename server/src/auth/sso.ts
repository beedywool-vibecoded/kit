// BlackLight SSO (OpenID Connect), the same client in every app and NumX: confidential client,
// authorization code + PKCE (S256), code exchanged over the back channel, user read on /userinfo.
//
// Plain names; an app's old prefixed ones (LOCK_SSO_ISSUER…, envPrefix) are read when unset (config.ts):
//   SSO_ISSUER         e.g. https://sso.example.com (empty: no BlackLight sign-in)
//   SSO_CLIENT_ID      defaults to the app's appId
//   SSO_CLIENT_SECRET  the client's secret, as in the SSO's OIDC_CLIENTS
//   SSO_INTERNAL_URL   optional: the SSO's address as this server sees it (Docker network…)
//   PUBLIC_URL         this server as browsers see it; the return URI <it>/auth/callback must be
//                      declared in OIDC_CLIENTS
import { createHash, randomBytes } from 'node:crypto';
import { app, env as appEnv, msg } from '../config.ts';

export interface SsoUser {
    sub: string;
    email: string;
    emailVerified: boolean;
    name: string;
    /** profile picture URL ('' when none) */
    picture: string;
}

interface Discovery {
    issuer: string;
    authorization_endpoint: string;
    token_endpoint: string;
    userinfo_endpoint: string;
    end_session_endpoint?: string;
}

/** What the token endpoint answers: tokens, or an OAuth error. */
interface TokenResponse {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    error?: string;
    error_description?: string;
}

/** The claims read from /userinfo; checked one by one, the server trusts none of them. */
interface UserInfo {
    sub?: unknown;
    email?: unknown;
    email_verified?: unknown;
    name?: string;
    preferred_username?: string;
    picture?: unknown;
}

interface Pending<T> {
    offline: boolean;
    verifier: string;
    nonce: string;
    redirectUri: string;
    created: number;
    data: T;
}

const PENDING_TTL = 10 * 60_000; // the SSO's authorization codes live 5 minutes; a login page left open, a bit more
const b64url = (b: Buffer) => b.toString('base64url');

export class SsoError extends Error {
    /** begin()'s data when the login was known (so its client can be told) */
    data?: unknown;
    /** refresh(): the refresh token no longer works (expired, NumX's access revoked on BlackLight…) */
    invalidGrant = false;
    constructor(message: string, data?: unknown) {
        super(message);
        this.data = data;
    }
}

export class Sso<T = unknown> {
    issuer: string;
    clientId: string;
    private secret: string;
    private internal: string;
    publicUrl: string;
    private discovery: Promise<Discovery> | null = null;
    private pending = new Map<string, Pending<T>>();

    /** `env`: how a variable is read (the app's prefixed name first); tests pass their own. */
    constructor(env: (name: string) => string | undefined = appEnv) {
        this.issuer = (env('SSO_ISSUER') ?? '').replace(/\/+$/, '');
        this.clientId = env('SSO_CLIENT_ID') ?? app().appId;
        this.secret = env('SSO_CLIENT_SECRET') ?? '';
        this.internal = (env('SSO_INTERNAL_URL') ?? '').replace(/\/+$/, '');
        this.publicUrl = (env('PUBLIC_URL') ?? `http://localhost:${env('PORT') ?? app().port}`).replace(/\/+$/, '');
    }

    get configured() {
        return !!(this.issuer && this.secret);
    }

    /** A page of the SSO (/register, /forgot-password, /account…). */
    page(path: string) {
        return `${this.issuer}${path}`;
    }

    /** Back-channel URL: the same endpoint, through SSO_INTERNAL_URL when set. */
    private back(url: string) {
        return this.internal && url.startsWith(this.issuer) ? this.internal + url.slice(this.issuer.length) : url;
    }

    private meta() {
        this.discovery ??= fetch(this.back(`${this.issuer}/.well-known/openid-configuration`))
            .then((r) => {
                if (!r.ok) throw new SsoError(`discovery: HTTP ${r.status}`);
                return r.json() as Promise<Discovery>;
            })
            .catch((e) => {
                this.discovery = null;
                throw e;
            }); // retried on the next login
        return this.discovery;
    }

    /** Starts a login: the URL to send the browser to (`offline`: also ask for a refresh token). */
    async begin(callbackPath: string, data: T, offline = false) {
        if (!this.configured) throw new SsoError('BlackLight SSO is not configured on this server.');
        const m = await this.meta();
        const now = Date.now();
        for (const [k, p] of this.pending) if (now - p.created > PENDING_TTL) this.pending.delete(k);
        const state = b64url(randomBytes(24));
        const verifier = b64url(randomBytes(32));
        const nonce = b64url(randomBytes(16));
        const redirectUri = `${this.publicUrl}${callbackPath}`;
        this.pending.set(state, { offline, verifier, nonce, redirectUri, created: now, data });
        const q = new URLSearchParams({
            response_type: 'code',
            client_id: this.clientId,
            redirect_uri: redirectUri,
            scope: offline ? 'openid email profile offline_access' : 'openid email profile',
            ...(offline ? { prompt: 'consent' } : {}),
            state,
            nonce,
            code_challenge: b64url(createHash('sha256').update(verifier).digest()),
            code_challenge_method: 'S256',
        });
        return `${m.authorization_endpoint}?${q}`;
    }

    /** The callback's query → the BlackLight user, begin()'s data and the refresh token ('' if none). */
    async finish(query: URLSearchParams): Promise<{ user: SsoUser; data: T; refreshToken: string }> {
        const state = query.get('state') ?? '';
        const p = this.pending.get(state);
        this.pending.delete(state);
        if (!p || Date.now() - p.created > PENDING_TTL) throw new SsoError('login expired, try again');
        try {
            return await this.exchange(query, p);
        } catch (e) {
            throw new SsoError(e instanceof Error ? e.message : String(e), p.data);
        }
    }

    private async token(body: Record<string, string>) {
        const m = await this.meta();
        const r = await fetch(this.back(m.token_endpoint), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Authorization: `Basic ${Buffer.from(`${encodeURIComponent(this.clientId)}:${encodeURIComponent(this.secret)}`).toString('base64')}`,
            },
            body: new URLSearchParams(body),
        });
        const j = (await r.json().catch(() => ({}))) as TokenResponse;
        if (!r.ok) {
            const e = new SsoError(`token: ${j.error_description ?? j.error ?? `HTTP ${r.status}`}`);
            e.invalidGrant = j.error === 'invalid_grant';
            throw e;
        }
        return j;
    }

    private async userinfo(accessToken: string): Promise<SsoUser> {
        const m = await this.meta();
        const info = await fetch(this.back(m.userinfo_endpoint), {
            headers: { Authorization: `Bearer ${accessToken}` },
        }).then(async (r) => {
            if (!r.ok) throw new SsoError(`userinfo: HTTP ${r.status}`);
            return r.json() as Promise<UserInfo>;
        });
        const email = String(info.email ?? '').toLowerCase();
        return {
            sub: String(info.sub),
            email,
            emailVerified: info.email_verified === true,
            name: String(info.name || info.preferred_username || email.split('@')[0] || msg('auth.defaultName')).slice(
                0,
                60
            ),
            picture: /^https?:\/\//.test(String(info.picture ?? '')) ? String(info.picture) : '',
        };
    }

    /** The account as BlackLight has it now, from a game login's refresh token (rotated: keep the new one). */
    async refresh(refreshToken: string): Promise<{ user: SsoUser; refreshToken: string }> {
        const t = await this.token({ grant_type: 'refresh_token', refresh_token: refreshToken });
        return { user: await this.userinfo(t.access_token), refreshToken: String(t.refresh_token ?? refreshToken) };
    }

    private async exchange(
        query: URLSearchParams,
        p: Pending<T>
    ): Promise<{ user: SsoUser; data: T; refreshToken: string }> {
        if (query.get('error'))
            throw new SsoError(
                query.get('error') === 'access_denied'
                    ? 'cancelled'
                    : query.get('error_description') || query.get('error') || 'login refused'
            );
        const code = query.get('code');
        if (!code) throw new SsoError('no authorization code');
        const m = await this.meta();
        if (query.get('iss') && query.get('iss') !== m.issuer) throw new SsoError('wrong issuer');

        const tokens = await this.token({
            grant_type: 'authorization_code',
            code,
            redirect_uri: p.redirectUri,
            code_verifier: p.verifier,
        });

        // The ID token comes straight from the token endpoint over the back channel, so its claims are checked
        // without verifying the signature (OpenID Connect Core 3.1.3.7).
        const claims = JSON.parse(
            Buffer.from(String(tokens.id_token ?? '').split('.')[1] ?? '', 'base64url').toString() || '{}'
        );
        const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
        if (
            claims.iss !== m.issuer ||
            !aud.includes(this.clientId) ||
            claims.nonce !== p.nonce ||
            !(claims.exp * 1000 > Date.now())
        ) {
            throw new SsoError('invalid ID token');
        }

        const user = await this.userinfo(tokens.access_token);
        if (user.sub !== claims.sub) throw new SsoError('userinfo does not match the ID token');
        return { user, data: p.data, refreshToken: p.offline ? String(tokens.refresh_token ?? '') : '' };
    }

    /** Where "log out" sends an admin: the SSO's end-session page, back to `returnTo`. */
    async logoutUrl(returnTo: string) {
        const m = await this.meta().catch(() => null);
        if (!m?.end_session_endpoint) return returnTo;
        return `${m.end_session_endpoint}?${new URLSearchParams({ client_id: this.clientId, post_logout_redirect_uri: returnTo })}`;
    }
}
