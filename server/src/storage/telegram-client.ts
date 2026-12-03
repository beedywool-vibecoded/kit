// The few things an app asks of a Telegram user account, as an interface: telegram.ts and the app's
// own storage code only talk to this, so the tests put a fake behind it instead of reaching
// Telegram. The real one is gramjs.ts (MTProto through GramJS); `raw` hands an app the GramJS client
// itself for what this interface doesn't cover (Cadence's music in Saved Messages). Errors carry Telegram's own `errorMessage` (PHONE_CODE_INVALID,
// SESSION_PASSWORD_NEEDED, FLOOD_WAIT…, with `seconds` for a flood wait).

export interface TgUser {
    id: string;
    name: string;
    username: string;
    phone: string;
}

/** The private channel the app's files go in. */
export interface TgChannel {
    id: string;
    hash: string;
    title: string;
}

export interface TgDocument {
    id: number;
    name: string;
    caption: string;
    size: number;
    date: number;
}

export interface TgClient {
    /** The session as a string (an auth key): what keeps the account signed in. Sealed, never sent out. */
    session(): string;
    sendCode(phone: string): Promise<{ hash: string; viaApp: boolean }>;
    /** null: the account has a password (two-step verification), checkPassword comes next. */
    signIn(phone: string, hash: string, code: string): Promise<TgUser | null>;
    passwordHint(): Promise<string>;
    checkPassword(password: string): Promise<TgUser>;
    /** The app's channel: `known` when it still exists, else one this account made before, else a new one. */
    channel(known: TgChannel | null): Promise<TgChannel>;
    /** One part of an upload (upload.saveFilePart, or saveBigFilePart when `big`). */
    savePart(fileId: string, part: number, parts: number, big: boolean, bytes: Buffer): Promise<void>;
    /** Posts the uploaded parts as a document in the channel (its file name, type and caption): its message id. */
    sendDocument(
        ch: TgChannel,
        fileId: string,
        parts: number,
        big: boolean,
        doc: { name: string; type: string; caption: string }
    ): Promise<number>;
    /** upload.getFile on the document of a message: `offset` and `limit` follow MTProto's rules. */
    readBlock(ch: TgChannel, msgId: number, offset: number, limit: number): Promise<Buffer>;
    /** The channel's documents, newest first (at most `limit`): message id, file name, caption, size, date (ms). */
    listDocuments(ch: TgChannel, limit: number): Promise<TgDocument[]>;
    deleteMessages(ch: TgChannel, ids: number[]): Promise<void>;
    /** The GramJS TelegramClient (undefined behind a fake): for an app's own calls, through useTelegram(). */
    raw?: unknown;
    logOut(): Promise<void>;
    close(): Promise<void>;
}

/** A client for a saved session ('' for a new one, to sign in). */
export type TgFactory = (session: string) => Promise<TgClient>;

export const tgError = (e: unknown): string => {
    const m = (e as { errorMessage?: unknown })?.errorMessage;
    return typeof m === 'string' ? m : '';
};
