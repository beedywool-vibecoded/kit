// Sends a stored file (or its thumbnail) to the browser: Range requests, decrypted chunk by chunk
// from where the file lives. The caller checked access first (an album, a pool, the owner).
import type { Request, Response } from 'express';
import { once } from 'node:events';
import { msg } from '../config.ts';
import { fail } from '../fail.ts';
import { CHUNK, chunkOf } from './crypto.ts';
import type { ServedFile } from './file.ts';
import { parseRange, plainChunks } from './reader.ts';

/** The most an open-ended range ("bytes=0-") gets in one answer. */
export const SLICE = 16 * 1024 * 1024;

export function sendThumb(res: Response, thumb: Buffer | null, mime: string | null) {
    if (!thumb) throw fail(404, msg('media.noThumb'), 'thumb_missing');
    res.setHeader('Content-Type', mime ?? 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
    res.end(thumb);
}

/** "Beach day.jpg" for a Content-Disposition header: plain ASCII, and the exact name in UTF-8. */
export const disposition = (name: string) =>
    `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

export interface SendOptions {
    /** Sent as an attachment under its name (default: when the query says download=1). */
    download?: boolean;
}

const HEADERS = [
    'Content-Type',
    'Content-Length',
    'Content-Range',
    'ETag',
    'Cache-Control',
    'Content-Security-Policy',
    'Content-Disposition',
];

export async function sendFile(req: Request, res: Response, f: ServedFile, opts: SendOptions = {}) {
    const range = parseRange(req.headers.range, f.size);
    if (range === 'bad') {
        res.setHeader('Content-Range', `bytes */${f.size}`);
        throw fail(416, msg('media.range'), 'range');
    }
    const start = range ? range[0] : 0;
    let end = range ? range[1] : f.size - 1;
    // An open-ended range ("bytes=0-", what video players ask) gets a slice: the player asks for
    // the next one as it plays, instead of the server fetching a whole film from its storage at once
    if (range && /-\s*$/.test(req.headers.range ?? '')) end = Math.min(end, start + SLICE - 1);
    res.status(range ? 206 : 200);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', String(end - start + 1));
    if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${f.size}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('ETag', `"${f.uid}"`);
    if (opts.download ?? req.query.download === '1') res.setHeader('Content-Disposition', disposition(f.name));
    // Opened on its own, the file can't run anything on this origin
    res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox"
    );
    if (req.method === 'HEAD') return void res.end();
    const ctrl = new AbortController();
    res.on('close', () => ctrl.abort());
    const first = chunkOf(start);
    let pos = first * CHUNK;
    try {
        // Nothing is written before the first chunk is open: a storage problem is still a clean error
        for await (const chunk of plainChunks(f, first, chunkOf(end), ctrl.signal)) {
            const from = Math.max(start - pos, 0);
            const to = Math.min(end + 1 - pos, chunk.length);
            pos += chunk.length;
            if (!res.write(chunk.subarray(from, to))) await once(res, 'drain', { signal: ctrl.signal });
            if (pos > end) break;
        }
        res.end();
    } catch (e) {
        if (ctrl.signal.aborted) return;
        if (!res.headersSent) {
            for (const h of HEADERS) res.removeHeader(h);
            // The error handler answers with the failure's own status
            res.status(200);
            throw e;
        }
        console.error('media: serving a file failed', e);
        res.destroy();
    }
}
