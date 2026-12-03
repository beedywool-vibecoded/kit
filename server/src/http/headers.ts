// Security headers for every answer. The Launcher (LAUNCHER_ORIGIN) may show the app in a frame, so
// the frame rules and every permission the app uses name it too: a permission not shared with the
// Launcher's frame fails inside it. Apps say what they use (`permissions`) and what they load from
// elsewhere (`csp`); everything else stays closed.
import type { RequestHandler } from 'express';

/** The Launcher allowed to frame the app (an origin), or '' when none: the app refuses every frame. */
export function launcherOrigin(): string {
    try {
        const u = new URL(process.env.LAUNCHER_ORIGIN ?? '');
        return /^https?:$/.test(u.protocol) ? u.origin : '';
    } catch {
        return '';
    }
}

/**
 * A browser feature the app uses: on (shared with the Launcher's frame) or off. Names are
 * Permissions-Policy's own (camera, microphone, geolocation, bluetooth, clipboard-write, autoplay,
 * fullscreen, picture-in-picture, screen-wake-lock, publickey-credentials-get…).
 */
export type Permissions = Record<string, boolean>;

// Off unless the app turns them on: the features a page could ask for without a reason
const CLOSED = ['geolocation', 'camera', 'microphone'];

/** Extra sources per CSP directive, added to 'self' (e.g. { connect: ['https://tiles.openfreemap.org'] }). */
export interface CspExtras {
    script?: string[];
    img?: string[];
    media?: string[];
    style?: string[];
    connect?: string[];
    worker?: string[];
    child?: string[];
    frame?: string[];
}

export interface HeaderOptions {
    permissions?: Permissions;
    csp?: CspExtras;
}

export function permissionsPolicy(permissions: Permissions = {}, launcher = launcherOrigin()): string {
    const selfAnd = launcher ? `(self "${launcher}")` : '(self)';
    const all: Record<string, boolean> = Object.fromEntries(CLOSED.map((n) => [n, false]));
    Object.assign(all, permissions);
    return Object.entries(all)
        .map(([name, on]) => `${name}=${on ? selfAnd : '()'}`)
        .join(', ');
}

export function contentSecurityPolicy(extra: CspExtras = {}, launcher = launcherOrigin()): string {
    const src = (base: string[], more: string[] = []) => [...base, ...more].join(' ');
    const parts = [
        "default-src 'self'",
        extra.script?.length ? `script-src ${src(["'self'"], extra.script)}` : '',
        `img-src ${src(["'self'", 'data:', 'blob:', 'https:'], extra.img)}`,
        extra.media?.length ? `media-src ${src(["'self'"], extra.media)}` : '',
        `style-src ${src(["'self'", "'unsafe-inline'"], extra.style)}`,
        "font-src 'self'",
        `connect-src ${src(["'self'"], extra.connect)}`,
        "manifest-src 'self'",
        `worker-src ${src(["'self'"], extra.worker)}`,
        extra.child?.length ? `child-src ${src([], extra.child)}` : '',
        extra.frame?.length ? `frame-src ${src([], extra.frame)}` : '',
        "base-uri 'none'",
        `frame-ancestors ${launcher ? `'self' ${launcher}` : "'none'"}`,
        "form-action 'self'",
    ];
    return parts.filter(Boolean).join('; ');
}

export function securityHeaders(opts: HeaderOptions = {}): RequestHandler {
    // Read once: LAUNCHER_ORIGIN is the server's own setting, it doesn't change while it runs
    const launcher = launcherOrigin();
    const permissions = permissionsPolicy(opts.permissions, launcher);
    const csp = contentSecurityPolicy(opts.csp, launcher);
    return (_req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        if (!launcher) res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Permissions-Policy', permissions);
        res.setHeader('Content-Security-Policy', csp);
        next();
    };
}
