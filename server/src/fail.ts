// An error the API answers as it is: its status, a message written for people and, when the client
// must tell cases apart, a code. `expose`: the message is shown even with a 5xx ("Telegram is not
// responding…"); anything else that breaks is logged and answered with a neutral line (http/errors.ts).
export type Failure = Error & { status: number; code?: string; expose: true };

export const fail = (status: number, message: string, code?: string): Failure =>
    Object.assign(new Error(message), { status, expose: true as const, ...(code ? { code } : {}) });

/** Whether `e` is a failure thrown on purpose (its message is for people). */
export const isFailure = (e: unknown): e is Failure =>
    e instanceof Error && typeof (e as { status?: unknown }).status === 'number' && (e as Failure).expose === true;
