// A fake Telegram behind the client interface (storage/telegram-client.ts): accounts that ask for a
// code, an account with two-step verification, the errors Telegram really sends, and the app's
// channel with uploads in parts and ranged reads (checked against MTProto's rules, from Stash's fake).
// Tests and local screenshots only (TELEGRAM_FAKE=1): nothing here reaches Telegram.
import assert from 'node:assert/strict';
import { app } from '../config.ts';
import type { TgChannel, TgClient, TgFactory, TgUser } from '../storage/telegram-client.ts';

const KiB = 1024;
const MiB = 1024 * KiB;

/** Accounts for local screenshots (TELEGRAM_FAKE=1): the code is always 12345. */
export const DEMO_ACCOUNTS: Record<string, FakeAccount> = {
    '+15550001111': {
        user: { id: '1001', name: 'Ana Rivera', username: 'ana_writes', phone: '+15550001111' },
        password: null,
    },
};

interface FakeAccount {
    user: TgUser;
    password: string | null;
}

const rpc = (errorMessage: string) => Object.assign(new Error(errorMessage), { errorMessage });

interface Channel extends TgChannel {
    owner: string;
    next: number;
    docs: Map<number, { name: string; type: string; caption: string; date: number; data: Buffer }>;
}

export interface FakeTelegram {
    create: TgFactory;
    /** Sessions this fake handed out, by the account they belong to. */
    sessions: Map<string, TgUser>;
    loggedOut: string[];
    channels: Map<string, Channel>;
    /** every part uploaded */
    received: Buffer[];
    /** every ranged read, to check their alignment */
    reads: { offset: number; limit: number }[];
    /** Telegram "down": every call of a signed-in account fails until it is false again */
    down: boolean;
}

export function fakeTelegram(accounts: Record<string, FakeAccount>): FakeTelegram {
    const sessions = new Map<string, TgUser>();
    const loggedOut: string[] = [];
    const channels = new Map<string, Channel>();
    const parts = new Map<string, Map<number, Buffer>>();
    const received: Buffer[] = [];
    const reads: { offset: number; limit: number }[] = [];
    let ids = 100;

    const create: TgFactory = async (saved) => {
        let current: FakeAccount | null = null;
        let session = saved;
        const me = () => {
            const u = sessions.get(session);
            if (!u) throw rpc('AUTH_KEY_UNREGISTERED');
            if (fake.down) throw rpc('RPC_CALL_FAIL');
            return u.id;
        };
        const own = (ch: TgChannel) => {
            const c = channels.get(ch.id);
            if (!c || c.owner !== me() || c.hash !== ch.hash) throw rpc('CHANNEL_INVALID');
            return c;
        };
        const client: TgClient = {
            session: () => session,
            async sendCode(phone) {
                const found = accounts[phone];
                if (!found) throw rpc('PHONE_NUMBER_INVALID');
                current = found;
                return { hash: `hash-${phone}`, viaApp: true };
            },
            async signIn(phone, hash, code) {
                if (!current || hash !== `hash-${phone}`) throw rpc('PHONE_CODE_EXPIRED');
                if (code !== '12345') throw rpc('PHONE_CODE_INVALID');
                // Two-step verification: no session until the password is checked
                if (current.password) return null;
                session = `session-${current.user.id}-${sessions.size + 1}`;
                sessions.set(session, current.user);
                return current.user;
            },
            async passwordHint() {
                return current?.password ? 'the usual one' : '';
            },
            async checkPassword(password) {
                if (!current?.password) throw rpc('SESSION_PASSWORD_NEEDED');
                if (password !== current.password) throw rpc('PASSWORD_HASH_INVALID');
                session = `session-${current.user.id}-${sessions.size + 1}`;
                sessions.set(session, current.user);
                return current.user;
            },
            async channel(known) {
                const id = me();
                if (known) {
                    const c = channels.get(known.id);
                    if (c && c.owner === id) return { id: c.id, hash: c.hash, title: c.title };
                }
                const found = [...channels.values()].find((c) => c.owner === id && c.title === app().appName);
                if (found) return { id: found.id, hash: found.hash, title: found.title };
                const c: Channel = {
                    id: String(++ids),
                    hash: String(Math.floor(Math.random() * 1e12)),
                    title: app().appName,
                    owner: id,
                    next: 1,
                    docs: new Map(),
                };
                channels.set(c.id, c);
                return { id: c.id, hash: c.hash, title: c.title };
            },
            async savePart(fileId, part, total, _big, bytes) {
                me();
                assert.ok(total <= 4000, 'at most 4000 parts a document');
                assert.ok(part >= 0 && part < total, 'part in range');
                assert.ok(bytes.length > 0 && bytes.length <= 512 * KiB, 'a part is at most 512 KiB');
                if (part < total - 1) assert.equal(bytes.length, 512 * KiB, 'parts but the last are 512 KiB');
                const m = parts.get(fileId) ?? new Map<number, Buffer>();
                m.set(part, Buffer.from(bytes));
                parts.set(fileId, m);
                received.push(Buffer.from(bytes));
            },
            async sendDocument(ch, fileId, total, big, { name, type, caption }) {
                const c = own(ch);
                const m = parts.get(fileId);
                assert.ok(m && m.size === total, 'every part was sent');
                const data = Buffer.concat(Array.from({ length: total }, (_, i) => m.get(i)!));
                assert.equal(big, data.length > 10 * MiB, 'big files above 10 MB only');
                parts.delete(fileId);
                const id = c.next++;
                c.docs.set(id, { name, type, caption, date: Date.now(), data });
                return id;
            },
            async readBlock(ch, msgId, offset, limit) {
                const d = own(ch).docs.get(msgId);
                if (!d) throw rpc('MESSAGE_ID_INVALID');
                reads.push({ offset, limit });
                if (offset % 4096 !== 0) throw rpc('OFFSET_INVALID');
                if (
                    limit % 4096 !== 0 ||
                    MiB % limit !== 0 ||
                    Math.floor(offset / MiB) !== Math.floor((offset + limit - 1) / MiB)
                )
                    throw rpc('LIMIT_INVALID');
                return Buffer.from(d.data.subarray(offset, offset + limit));
            },
            async listDocuments(ch, limit) {
                return [...own(ch).docs.entries()]
                    .sort((a, b) => b[0] - a[0])
                    .slice(0, limit)
                    .map(([id, d]) => ({ id, name: d.name, caption: d.caption, size: d.data.length, date: d.date }));
            },
            async deleteMessages(ch, list) {
                const c = own(ch);
                for (const id of list) c.docs.delete(id);
            },
            async logOut() {
                if (session) loggedOut.push(session);
            },
            async close() {
                // nothing to close
            },
        };
        return client;
    };

    const fake: FakeTelegram = { create, sessions, loggedOut, channels, received, reads, down: false };
    return fake;
}
