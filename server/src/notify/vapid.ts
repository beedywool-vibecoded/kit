// VAPID keys (RFC 8292) for push notifications: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (base64url, read
// through env(): an app's old prefixed names, LOCK_VAPID_PUBLIC_KEY…, still work;
// `npx web-push generate-vapid-keys`) or, when unset, generated once into DATA_DIR/vapid.json
// (mode 0600). New keys invalidate the existing subscriptions: browsers subscribe again the next
// time the app opens.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import webpush from 'web-push';
import { env } from '../config.ts';
import { dataDir } from '../db.ts';

export interface Vapid {
    publicKey: string;
    privateKey: string;
    subject: string;
}

const B64URL = /^[A-Za-z0-9_-]+$/;
let cached: Vapid | null = null;

function subject(): string {
    const set = (env('VAPID_SUBJECT') ?? '').trim();
    if (set) {
        if (!/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(set))
            throw new Error('VAPID_SUBJECT must be a mailto: address or an https:// URL.');
        return set;
    }
    // Push services (Apple above all) want a reachable subject: the public URL when there is one
    const pub = (env('PUBLIC_URL') ?? '').trim().replace(/\/+$/, '');
    return pub.startsWith('https://') ? pub : 'mailto:app@example.com';
}

export function vapid(): Vapid {
    if (cached) return cached;
    const pub = (env('VAPID_PUBLIC_KEY') ?? '').trim();
    const priv = (env('VAPID_PRIVATE_KEY') ?? '').trim();
    if (pub || priv) {
        if (!pub || !priv) throw new Error('Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither.');
        if (!B64URL.test(pub) || Buffer.from(pub, 'base64url').length !== 65)
            throw new Error('VAPID_PUBLIC_KEY must be a base64url P-256 public key (65 bytes).');
        if (!B64URL.test(priv) || Buffer.from(priv, 'base64url').length !== 32)
            throw new Error('VAPID_PRIVATE_KEY must be a base64url P-256 private key (32 bytes).');
        cached = { publicKey: pub, privateKey: priv, subject: subject() };
        return cached;
    }
    const dir = dataDir();
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'vapid.json');
    let keys: { publicKey: string; privateKey: string };
    if (existsSync(file)) {
        keys = JSON.parse(readFileSync(file, 'utf8')) as typeof keys;
        if (typeof keys.publicKey !== 'string' || typeof keys.privateKey !== 'string')
            throw new Error(`${file} is not a VAPID key pair.`);
    } else {
        keys = webpush.generateVAPIDKeys();
        writeFileSync(file, JSON.stringify(keys) + '\n', { mode: 0o600, flag: 'wx' });
        chmodSync(file, 0o600);
    }
    cached = { publicKey: keys.publicKey, privateKey: keys.privateKey, subject: subject() };
    return cached;
}
