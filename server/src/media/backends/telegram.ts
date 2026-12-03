// Telegram as a backend: documents in the private channel the app makes in the person's Telegram
// account (storage/telegram.ts signs it in and keeps the session), encrypted like every other
// storage's (Telegram only ever sees ciphertext under a meaningless name). Uploads go in 512 KiB
// parts (MTProto's largest), a document holds at most 3984 parts (under Telegram's 2 GB), a bigger
// file goes in several; reads are 512 KiB blocks of upload.getFile, aligned the way MTProto wants.
// Bytes only pass through memory.
import { randomBytes } from 'node:crypto';
import { fail } from '../../fail.ts';
import { asFail, telegramConfigured, telegramFiles, telegramStatus } from '../../storage/telegram.ts';
import { mediaOptions } from '../options.ts';
import type { Backend, PushResult } from './types.ts';

/** Upload parts and read blocks: 512 KiB (MTProto: a part divides 512 KiB; a read stays in a 1 MiB block). */
export const TG_PART = 512 * 1024;
/** Parts per document: 3984, under Telegram's 4000 (2 GB); tests make it small to see files split. */
export const tgLimits = { segmentParts: 3984 };
/** Encrypted bytes per document. */
const segment = () => tgLimits.segmentParts * TG_PART;
/** Up to 10 MB a document is a "small" file (upload.saveFilePart), above a big one. */
const SMALL = 10 * 1024 * 1024;
/** Parts sent at once. */
const PARALLEL = 4;

interface TgUpload {
    /** the document being uploaded (MTProto file id, a random long) */
    fileId: string;
    /** documents already posted, in order */
    msgs: number[];
}

const newFileId = () => randomBytes(8).readBigInt64BE().toString();

async function inParallel<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
    let i = 0;
    await Promise.all(
        Array.from({ length: Math.min(n, items.length) }, async () => {
            while (i < items.length) await fn(items[i++]!);
        })
    );
}

export const telegramBackend: Backend = {
    id: 'telegram',
    label: 'Telegram',
    ready(owner) {
        const s = telegramConfigured() ? telegramStatus(owner) : null;
        return Boolean(s && !s.error);
    },
    connected: (owner) => Boolean(telegramConfigured() && telegramStatus(owner)),
    async begin(owner) {
        // Connects now: a Telegram that doesn't answer sends the file to the other storage instead
        await telegramFiles(owner);
        return JSON.stringify({ fileId: newFileId(), msgs: [] } satisfies TgUpload);
    },
    async push(owner, uid, st, pending, final): Promise<PushResult> {
        const { c, ch } = await telegramFiles(owner);
        let up = JSON.parse(st.session) as TgUpload;
        let sent = st.sent;
        let rest = pending;
        const SEG = segment();
        try {
            for (;;) {
                const segStart = Math.floor(sent / SEG) * SEG;
                const segEnd = Math.min(segStart + SEG, st.total);
                const parts = Math.ceil((segEnd - segStart) / TG_PART);
                const big = segEnd - segStart > SMALL;
                const avail = Math.min(rest.length, segEnd - sent);
                // Whole parts only, but the document's last one may be short
                const n = sent + avail === segEnd ? avail : avail - (avail % TG_PART);
                if (n === 0) break;
                const first = (sent - segStart) / TG_PART;
                const idx = Array.from({ length: Math.ceil(n / TG_PART) }, (_, k) => k);
                const data = rest;
                await inParallel(idx, PARALLEL, (k) =>
                    c.savePart(
                        up.fileId,
                        first + k,
                        parts,
                        big,
                        data.subarray(k * TG_PART, Math.min((k + 1) * TG_PART, n))
                    )
                );
                sent += n;
                rest = rest.subarray(n);
                if (sent === segEnd) {
                    const base = mediaOptions().fileName(uid);
                    const name = up.msgs.length ? `${base}-${up.msgs.length + 1}` : base;
                    const msg = await c.sendDocument(ch, up.fileId, parts, big, {
                        name,
                        type: 'application/octet-stream',
                        caption: '',
                    });
                    up = { fileId: newFileId(), msgs: [...up.msgs, msg] };
                    if (sent === st.total)
                        return { sent, rest: Buffer.alloc(0), ref: up.msgs.join(','), session: JSON.stringify(up) };
                }
            }
        } catch (e) {
            throw asFail(owner, e);
        }
        if (final) throw fail(502, 'Telegram did not take the whole file: send it again.', 'telegram_error');
        return { sent, rest, ref: null, session: JSON.stringify(up) };
    },
    async *read(owner, ref, start, end, signal) {
        const { c, ch } = await telegramFiles(owner);
        const msgs = ref.split(',').map(Number);
        const SEG = segment();
        // Blocks never cross a document (a document is a whole number of blocks)
        const block = (pos: number) => {
            const seg = Math.floor(pos / SEG);
            const inSeg = pos - seg * SEG;
            const offset = inSeg - (inSeg % TG_PART);
            const msg = msgs[seg];
            if (msg === undefined) throw fail(404, 'This file is no longer on Telegram.', 'telegram_missing');
            return { at: seg * SEG + offset, p: c.readBlock(ch, msg, offset, TG_PART) };
        };
        let pos = start;
        // One block ahead while the previous one goes out: a video plays without waiting on each
        let next: { at: number; p: Promise<Buffer> } | null = block(pos);
        next.p.catch(() => undefined);
        while (next && !signal.aborted) {
            const cur: { at: number; p: Promise<Buffer> } = next;
            let bytes: Buffer;
            try {
                bytes = await cur.p;
            } catch (e) {
                throw asFail(owner, e);
            }
            const from = pos - cur.at;
            const piece = bytes.subarray(from, Math.min(bytes.length, end + 1 - cur.at));
            if (!piece.length) throw fail(502, 'Telegram sent less than asked.', 'telegram_error');
            pos += piece.length;
            next = pos <= end ? block(pos) : null;
            next?.p.catch(() => undefined);
            yield piece;
        }
    },
    async remove(owner, ref) {
        const { c, ch } = await telegramFiles(owner);
        try {
            await c.deleteMessages(ch, ref.split(',').map(Number));
        } catch (e) {
            throw asFail(owner, e);
        }
    },
};
