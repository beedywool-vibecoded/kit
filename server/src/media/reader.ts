// Reading a file back: the encrypted chunks a byte range touches, from the disk cache or from where
// the file lives (one ranged read for a run of missing chunks), opened one at a time so memory stays
// at a chunk or two whatever the file's size.
import { msg } from '../config.ts';
import { backendOf } from './backends/index.ts';
import { cacheGet, cacheHas, cachePut } from './cache.ts';
import { chunkOf, decryptChunk, encSpan, unwrapKey } from './crypto.ts';
import type { StoredFile } from './file.ts';

/** Chunks fetched in one request at most (16 MiB). */
const RUN = 16;

/** Plaintext chunks `first`..`last` of a file, in order. */
export async function* plainChunks(
    f: StoredFile,
    first: number,
    last: number,
    signal: AbortSignal
): AsyncGenerator<Buffer> {
    if (!f.backend || !f.ref) throw new Error(msg('media.notStored'));
    const b = backendOf(f.backend);
    const ref = f.ref;
    const fk = unwrapKey(f.uid, f.wrapped);
    for (let i = first; i <= last && !signal.aborted;) {
        const hit = b.local ? null : cacheGet(f.uid, i);
        if (hit) {
            yield decryptChunk(fk, f.uid, i, hit);
            i++;
            continue;
        }
        // A run of chunks not in the cache, read in one request
        let j = i;
        while (j < last && j - i < RUN - 1 && (b.local || !cacheHas(f.uid, j + 1))) j++;
        const a = encSpan(f.size, i);
        const z = encSpan(f.size, j);
        let buf: Buffer = Buffer.alloc(0);
        let k = i;
        for await (const part of b.read(f.owner, ref, a.start, z.start + z.length - 1, signal)) {
            buf = buf.length ? Buffer.concat([buf, part]) : part;
            while (k <= j) {
                const s = encSpan(f.size, k);
                if (buf.length < s.length) break;
                const sealed = Buffer.from(buf.subarray(0, s.length));
                buf = buf.subarray(s.length);
                if (!b.local) cachePut(f.uid, k, sealed);
                yield decryptChunk(fk, f.uid, k, sealed);
                k++;
            }
            if (k > j) break;
        }
        if (k <= j && !signal.aborted) throw new Error('The storage sent less than asked.');
        i = j + 1;
    }
}

/** The whole file, in memory (small files only: a journal's picture, the editor's copy). */
export async function readWhole(f: StoredFile, signal = AbortSignal.timeout(120_000)): Promise<Buffer> {
    const parts: Buffer[] = [];
    for await (const c of plainChunks(f, 0, Math.max(0, chunkOf(f.size - 1)), signal)) parts.push(c);
    return Buffer.concat(parts);
}

/** Range header -> [start, end] in plaintext bytes; null: whole file; 'bad': unsatisfiable. */
export function parseRange(header: string | undefined, size: number): [number, number] | null | 'bad' {
    if (!header) return null;
    const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!m || (!m[1] && !m[2])) return null;
    let start: number;
    let end: number;
    if (!m[1]) {
        start = Math.max(0, size - Number(m[2]));
        end = size - 1;
    } else {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    }
    if (start >= size || start > end) return 'bad';
    return [start, end];
}
