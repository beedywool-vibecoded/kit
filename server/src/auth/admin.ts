// /api/admin (the admins of ADMINS): known accounts and the allowlist. `onAccessChange` tells the app
// when an address gains or loses access (close its live connections, forget invites to it…).
import { Router } from 'express';
import { requireAdmin } from './session.ts';
import { addAllowed, adminsFromEnv, listAllowlist, listUsers, removeAllowed } from './users.ts';

export interface AdminOptions {
    onAccessChange?: (entry: string, allowed: boolean) => void;
}

export function adminRouter(opts: AdminOptions = {}) {
    const admin = Router();
    admin.use(requireAdmin);

    admin.get('/users', (_req, res) => {
        res.json({ users: listUsers(), envAdmins: adminsFromEnv() });
    });

    admin.get('/allowlist', (_req, res) => {
        res.json({ allowlist: listAllowlist() });
    });

    admin.post('/allowlist', (req, res) => {
        const entry = String(req.body?.entry ?? '');
        addAllowed(entry, req.user?.email || req.user?.sub || 'admin', String(req.body?.note ?? ''));
        opts.onAccessChange?.(entry.trim().toLowerCase(), true);
        res.json({ allowlist: listAllowlist() });
    });

    admin.delete('/allowlist/:entry', (req, res) => {
        const entry = String(req.params.entry).trim().toLowerCase();
        removeAllowed(entry);
        // The account's open session stops at its next request (session.ts); the app closes the rest
        opts.onAccessChange?.(entry, false);
        res.json({ allowlist: listAllowlist() });
    });

    return admin;
}
