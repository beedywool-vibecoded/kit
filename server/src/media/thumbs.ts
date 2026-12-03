// Thumbnails stay in the app's database (a few dozen KiB each), sealed like everything else and
// bound to their file. Their type is read from their first bytes, never from what the client says.
import { msg } from '../config.ts';
import { fail } from '../fail.ts';
import { seal, unseal } from '../storage/secret.ts';

/** The largest thumbnail taken. */
export const THUMB_MAX = 512 * 1024;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A thumbnail's type (WebP, JPEG or PNG); null: none of them. */
export function thumbMime(b: Buffer): string | null {
    if (b.length > THUMB_MAX) throw fail(413, msg('media.thumbTooLarge'), 'thumb_too_large');
    if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
        return 'image/webp';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length >= 8 && b.subarray(0, 8).equals(PNG)) return 'image/png';
    return null;
}

/** What goes in the database: the sealed thumbnail and its type, or nulls when it isn't an image. */
export function sealThumb(uid: string, thumb: Buffer | null): { thumb: Buffer | null; mime: string | null } {
    const mime = thumb?.length ? thumbMime(thumb) : null;
    return mime && thumb ? { thumb: seal(`media-thumb:${uid}`, thumb), mime } : { thumb: null, mime: null };
}

export const openThumb = (uid: string, sealed: Uint8Array | null) =>
    sealed ? unseal(`media-thumb:${uid}`, Buffer.from(sealed)) : null;
