// A second fixture: an app that uses the sign-in hooks (invite links, guests, a name of its own) and
// is told when access changes. What Forge, Frames, Verse (invites), Lock and Escale (guests) need.
import { defineApp, createServer, allowByInvite, type User } from '../../src/index.ts';

defineApp({ appId: 'hooks', appName: 'Hooks' });

export const seen: { signIns: string[]; access: [string, boolean][]; logouts: number } = {
    signIns: [],
    access: [],
    logouts: 0,
};
/** Addresses that something was shared with: their owners sign in as guests. */
export const sharedWith = new Set<string>();

export const { app } = createServer({
    auth: {
        // /join/ok is a valid invite link: its holder is let in, and stays in (allowlisted on the way)
        admit: (user, next) => next === '/join/ok' && user.emailVerified && allowByInvite(user.email, 'invite'),
        guest: (u) => sharedWith.has(u.email.toLowerCase()),
        guestLanding: '/shared',
        onSignIn: (u: User) => void seen.signIns.push(u.sub),
        decorateUser: (u) => ({ ...u, name: u.name.toUpperCase() }),
        onLogout: () => void seen.logouts++,
        sessionExtras: (_req, user) => ({ shout: user ? user.name : null }),
    },
    // Before sign-in: the sign-in routes see it too
    early: [
        (req, res, next) => {
            res.setHeader('X-Early', req.path);
            next();
        },
    ],
    admin: { onAccessChange: (entry, allowed) => void seen.access.push([entry, allowed]) },
    routes(app, requireAuth) {
        app.get('/api/whoami', requireAuth, (req, res) => {
            res.json({ name: req.user!.name, guest: Boolean(req.user!.guest) });
        });
    },
});
