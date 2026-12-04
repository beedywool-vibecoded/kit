// The picture alone, turned, flipped, straightened, cropped and coloured on a 2D canvas: the CPU way,
// for the saved file (in a worker: editorSave.worker.ts) and the preview where WebGL2 is missing. Kept
// apart from editorRender.ts (fonts, theme colours, the DOM) so a worker can load it.
import { applyToPixels, isPlain, pipelineOf, type Look } from './editorColor.ts';
import { outputMatrix, type Geometry, type Size } from './editorGeometry.ts';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * The picture turned, flipped, straightened and cropped by `geometry`, its colours set by `look`,
 * on `g`'s canvas at `scale` (the canvas is the output's size × scale). `full`: the whole frame,
 * not the crop (the crop tool shows it all).
 */
export function drawPicture(
    g: Ctx2D,
    picture: CanvasImageSource,
    src: Size,
    geometry: Geometry,
    look: Look,
    scale: number,
    background = ''
) {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    // Straightened, the corners past the picture stay dark rather than see-through
    if (background || geometry.angle) {
        g.fillStyle = background || '#000000';
        g.fillRect(0, 0, g.canvas.width, g.canvas.height);
    }
    const m = outputMatrix(src, geometry);
    g.setTransform(m[0] * scale, m[1] * scale, m[2] * scale, m[3] * scale, m[4] * scale, m[5] * scale);
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, 0, 0, src.w, src.h);
    g.restore();
    if (!isPlain(look) && g.canvas.width && g.canvas.height) {
        const img = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
        applyToPixels(img.data, pipelineOf(look));
        g.putImageData(img, 0, 0);
    }
}
