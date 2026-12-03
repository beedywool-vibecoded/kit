// App lock PIN: PBKDF2-SHA-256 with a random salt (Web Crypto), and the wrong-PIN wait.
// A privacy screen for this device, not a server security boundary. No Vue here: tested in Node.

export interface PinRecord {
    salt: string; // base64
    hash: string; // base64, 32 bytes
    iterations: number;
}

export interface Lockout {
    fails: number; // wrong PINs in a row
    until: number; // ms epoch; 0 when no wait
}

export const PIN_ITERATIONS = 210_000;
export const FAILS_PER_WAIT = 5;
export const FIRST_WAIT = 30_000;

export const validPin = (pin: string) => /^\d{4,8}$/.test(pin);

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
        key,
        256
    );
    return new Uint8Array(bits);
}

export async function hashPin(pin: string, iterations = PIN_ITERATIONS): Promise<PinRecord> {
    if (!validPin(pin)) throw new Error('The PIN must be 4 to 8 digits.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { salt: b64(salt), hash: b64(await derive(pin, salt, iterations)), iterations };
}

export async function verifyPin(pin: string, rec: PinRecord): Promise<boolean> {
    if (!validPin(pin)) return false;
    const got = await derive(pin, unb64(rec.salt), rec.iterations);
    const want = unb64(rec.hash);
    if (got.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff |= got[i]! ^ want[i]!;
    return diff === 0;
}

/** Every 5th wrong PIN in a row starts a wait: 30 s, then 60 s, 120 s... */
export function afterFailure(l: Lockout, now: number): Lockout {
    const fails = l.fails + 1;
    if (fails % FAILS_PER_WAIT !== 0) return { fails, until: l.until };
    const round = fails / FAILS_PER_WAIT;
    return { fails, until: now + FIRST_WAIT * 2 ** (round - 1) };
}

export const waitLeft = (l: Lockout, now: number) => Math.max(0, l.until - now);

export const NO_LOCKOUT: Lockout = { fails: 0, until: 0 };
