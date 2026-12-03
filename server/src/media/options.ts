// What an app may change in the media pipeline without editing the kit, given once by
// configureMedia() before the first upload. Every default is what a new app wants; the options exist
// so an app that kept files before the kit (Frames, Stash) reads them back under the names it used.
import { app } from '../config.ts';

export interface MediaOptions {
    /**
     * The table holding each account's favorite storage (default storage_favorite; Stash:
     * media_favorite). Made on first use: (owner TEXT PRIMARY KEY, favorite TEXT NOT NULL).
     */
    favoriteTable: string;
    /** The prefix binding a sealed upload session to its file (default 'upload-session'; Stash: 'drive-session'). */
    sessionAad: string;
    /** The name a file gets on Drive, in Telegram and on Nextcloud: says nothing of the content (default "<appId>-<uid>"). */
    fileName: (uid: string) => string;
    /** The largest file accepted, in plaintext bytes (default 20 GiB). */
    maxFile: number;
}

const GiB = 1024 * 1024 * 1024;

let chosen: Partial<MediaOptions> = {};

/** Before the first upload: the names an existing app already used. */
export function configureMedia(opts: Partial<MediaOptions>) {
    if (opts.favoriteTable !== undefined && !/^[a-z_][a-z0-9_]{0,62}$/i.test(opts.favoriteTable))
        throw new Error('configureMedia: favoriteTable is a plain table name.');
    chosen = { ...chosen, ...opts };
}

/** The options now (read when used: the app's identity is known only after defineApp()). */
export const mediaOptions = (): MediaOptions => ({
    favoriteTable: 'storage_favorite',
    sessionAad: 'upload-session',
    fileName: (uid) => `${app().appId}-${uid}`,
    maxFile: 20 * GiB,
    ...chosen,
});
