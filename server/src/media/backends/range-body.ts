// The body of a ranged download (Drive, Nextcloud), cut to the range asked.

/**
 * Bytes [start, end] of a ranged download's body, in pieces. A server that ignores Range answers 200
 * with the whole file: what comes before the range is skipped.
 */
export async function* rangeBody(
    res: { status: number; body: unknown },
    start: number,
    end: number
): AsyncGenerator<Buffer> {
    let skip = res.status === 200 ? start : 0;
    let left = end - start + 1;
    for await (const part of res.body as AsyncIterable<Uint8Array>) {
        let p = Buffer.from(part);
        if (skip) {
            const n = Math.min(skip, p.length);
            p = p.subarray(n);
            skip -= n;
        }
        if (!p.length) continue;
        if (p.length > left) p = p.subarray(0, left);
        left -= p.length;
        yield p;
        if (left <= 0) return;
    }
}
