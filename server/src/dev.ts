// Development allowances: acting as a made-up account (/auth/dev/as), a fake Telegram (TELEGRAM_FAKE),
// a Nextcloud on http:// or a local address (NEXTCLOUD_ALLOW_LOCAL). Each one opens a hole on a real
// server, so a variable alone never turns one on: the server must also be a development one (never
// NODE_ENV=production) and either without accounts (AUTH=none: nobody else can sign in anyway) or
// under the test runner. A server with real sign-in and NODE_ENV forgotten keeps them off.
export function devAllowed(): boolean {
    if (process.env.NODE_ENV === 'production') return false;
    return (
        process.env.AUTH === 'none' || process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT !== undefined
    );
}

const FLAGS = ['TELEGRAM_FAKE', 'NEXTCLOUD_ALLOW_LOCAL'] as const;

/** Said loudly at start-up: a development variable set where it is ignored (or where it is on). */
export function devWarnings(log: (text: string) => void = console.error): string[] {
    const set = FLAGS.filter((f) => process.env[f] === '1');
    const out: string[] = [];
    if (process.env.AUTH === 'none' && process.env.NODE_ENV === 'production')
        out.push('AUTH=none with NODE_ENV=production: anyone who reaches this server is its admin.');
    if (set.length && !devAllowed())
        out.push(
            `${set.join(', ')} ignored: development variables work only outside production, with AUTH=none or in the tests.`
        );
    else if (set.length) out.push(`${set.join(', ')} on: development only, never on a server others can reach.`);
    for (const line of out) log(`WARNING: ${line}`);
    return out;
}
