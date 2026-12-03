// Shapes of the answers the kit itself reads (the session, the access lists of AccessCard). Keep
// them next to the server's: one interface per answer, documented when a field isn't obvious.
// An app's own answers stay in the app (its lib/types.ts). A field only one app's server sends is
// added there by declaration merging, not here:
//   declare module '@beedywool/kit/lib/types' { interface SessionUser { ssoName?: string; guest?: boolean } }

export interface SessionUser {
    sub: string;
    email: string;
    name: string;
    picture: string;
    admin: boolean;
}

export interface AllowEntry {
    entry: string;
    addedBy: string;
    added: number;
    note: string;
}

export interface AccountRow {
    sub: string;
    email: string;
    name: string;
    picture: string;
    lastLogin: number;
    admin: boolean;
    allowed: boolean;
}
