// Draws the saved photo off the main thread: the original turned, cropped and coloured at full size
// (editorPicture.ts, the same code as the preview's CPU way), then either the file itself (nothing
// drawn over it) or the picture back to the page, which adds the elements (they need its fonts and
// theme colours) and encodes. A 24 MP photo's colours are a second of work a phone's page would
// otherwise spend frozen.
import { drawPicture } from './editorPicture';
import type { Look } from './editorColor';
import type { Geometry, Size } from './editorGeometry';

export interface SaveJob {
    image: ImageBitmap;
    src: Size;
    geometry: Geometry;
    look: Look;
    out: Size & { scale: number };
    background: string;
    /** the file's type, when the worker makes the file */
    encode: string | null;
}
export type SaveAnswer = { blob: Blob } | { bitmap: ImageBitmap } | { error: string };

const post = (a: SaveAnswer, transfer: Transferable[] = []) =>
    (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(a, transfer);

self.onmessage = async (e: MessageEvent<SaveJob>) => {
    const j = e.data;
    try {
        const c = new OffscreenCanvas(j.out.w, j.out.h);
        const g = c.getContext('2d', { willReadFrequently: true });
        if (!g) throw new Error('no canvas');
        drawPicture(g, j.image, j.src, j.geometry, j.look, j.out.scale, j.background);
        j.image.close();
        if (j.encode) post({ blob: await c.convertToBlob({ type: j.encode, quality: 0.92 }) });
        else {
            const bitmap = c.transferToImageBitmap();
            post({ bitmap }, [bitmap]);
        }
    } catch (err) {
        post({ error: err instanceof Error ? err.message : String(err) });
    }
};
