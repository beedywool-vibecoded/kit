// What the pipeline needs to know of a stored file, whatever the app's table looks like: an app maps
// its row to this (Frames: `ref`, Stash: `drive_id`; each app's `state` says where the file is).

import type { BackendId } from './backends/types.ts';

export interface StoredFile {
    /** The file's random id: bound into its key and every chunk, never shown. */
    uid: string;
    /** Whose storage holds it. */
    owner: string;
    /** Plaintext bytes. */
    size: number;
    /** Its data key, wrapped (crypto.ts wrapKey). */
    wrapped: Uint8Array;
    /** Where it is; null: not stored yet (an upload still arriving). */
    backend: BackendId | null;
    /** Its reference there (a Drive file id, Telegram message ids "12,13", a Nextcloud path). */
    ref: string | null;
}

/** A file as sent to the browser. */
export interface ServedFile extends StoredFile {
    mime: string;
    /** The name a download gets. */
    name: string;
}
