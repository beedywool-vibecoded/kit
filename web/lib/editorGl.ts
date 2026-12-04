// The editor's preview on the GPU: the picture turned, flipped, straightened and cropped
// (lib/editorGeometry.ts) and its colours (lib/editorColor.ts) in one WebGL2 pass, so dragging a dial,
// straightening or playing a video with a filter costs a draw call instead of reading and writing every
// pixel on the main thread. The saved file still comes from the canvas code (lib/editorRender.ts
// drawPicture, CPU): the shader below does the same maths (`shadeColor` is its line-by-line copy in
// TypeScript, tested against applyToPixels in editorGl.test.ts), so what shows is what is saved.
import { invert, outputMatrix, type Geometry, type Mat, type Size } from './editorGeometry.ts';
import { isPlain, pipelineOf, type Look, type Pipeline } from './editorColor.ts';

const VERT = `#version 300 es
// One triangle over the whole canvas
void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_img;
uniform sampler2D u_curve;  // 256 x 1, R32F: the tone curve
uniform mat3 u_inv;         // canvas pixel -> source pixel
uniform vec2 u_src;         // the source's size, in the geometry's pixels
uniform float u_k;          // canvas pixels per source pixel (for the soft edge)
uniform float u_h;          // the canvas's height (gl_FragCoord counts from the bottom)
uniform vec4 u_bg;          // past the picture (straightened): black, or see-through
uniform mat3 u_m;           // the colour matrix (rows r, g, b)
uniform vec3 u_off;         // its offsets
uniform bool u_color;
out vec4 outColor;

float tone(float v) {
    // Between two entries of the table, like applyColor: exact on whole byte values
    float x = clamp(v, 0.0, 1.0) * 255.0;
    float i = min(254.0, floor(x));
    float a = texelFetch(u_curve, ivec2(int(i), 0), 0).r;
    float b = texelFetch(u_curve, ivec2(int(i) + 1, 0), 0).r;
    return a + (b - a) * (x - i);
}

void main() {
    vec2 p = vec2(gl_FragCoord.x, u_h - gl_FragCoord.y);
    vec2 s = (u_inv * vec3(p, 1.0)).xy;
    // How much of this canvas pixel the picture covers (a soft edge when it is turned)
    float d = min(min(s.x, s.y), min(u_src.x - s.x, u_src.y - s.y)) * u_k;
    float cover = clamp(d + 0.5, 0.0, 1.0);
    vec4 c = texture(u_img, s / u_src);
    // Straight (not premultiplied) colour, like the canvas's pixels
    vec4 px = mix(u_bg, c, cover);
    vec3 rgb = px.rgb;
    if (u_color) {
        vec3 t = vec3(tone(rgb.r), tone(rgb.g), tone(rgb.b));
        rgb = clamp(t * u_m + u_off, 0.0, 1.0);
    }
    outColor = vec4(rgb * px.a, px.a);
}`;

/** The shader's colour step in TypeScript (the same lines), for the tests: 0 to 1 in and out. */
export function shadeColor(p: Pipeline, rgb: [number, number, number]): [number, number, number] {
    const tone = (v: number) => {
        const x = Math.min(1, Math.max(0, v)) * 255;
        const i = Math.min(254, Math.floor(x));
        const a = p.curve[i]!;
        const b = p.curve[i + 1]!;
        return a + (b - a) * (x - i);
    };
    const t = rgb.map(tone) as [number, number, number];
    const m = p.m;
    const c = (v: number) => Math.min(1, Math.max(0, v));
    return [
        c(m[0] * t[0] + m[1] * t[1] + m[2] * t[2] + m[3]),
        c(m[4] * t[0] + m[5] * t[1] + m[6] * t[2] + m[7]),
        c(m[8] * t[0] + m[9] * t[1] + m[10] * t[2] + m[11]),
    ];
}

/** Canvas pixel -> source pixel for a canvas drawn at `scale` (the inverse of drawPicture's transform). */
export function canvasToSource(src: Size, g: Geometry, scale: number): Mat {
    const m = outputMatrix(src, g);
    return invert([m[0] * scale, m[1] * scale, m[2] * scale, m[3] * scale, m[4] * scale, m[5] * scale]);
}

type Source = TexImageSource;

export class PictureGl {
    private gl: WebGL2RenderingContext;
    private prog: WebGLProgram;
    private img: WebGLTexture;
    private curve: WebGLTexture;
    private u: Record<string, WebGLUniformLocation | null> = {};
    private lookKey = '';
    private source: Source | null = null;
    lost = false;

    private constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
        const sh = (type: number, text: string) => {
            const s = gl.createShader(type)!;
            gl.shaderSource(s, text);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
            return s;
        };
        const prog = gl.createProgram()!;
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
        gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'program');
        this.prog = prog;
        gl.useProgram(prog);
        for (const n of ['u_img', 'u_curve', 'u_inv', 'u_src', 'u_k', 'u_h', 'u_bg', 'u_m', 'u_off', 'u_color'])
            this.u[n] = gl.getUniformLocation(prog, n);
        gl.uniform1i(this.u.u_img!, 0);
        gl.uniform1i(this.u.u_curve!, 1);
        this.img = gl.createTexture()!;
        this.curve = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.curve);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        // The pixels as they are (no premultiplying, no colour conversion): what the canvas reads too
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    }

    /** WebGL2 on this canvas, or null (then the canvas way, on the CPU). */
    static create(canvas: HTMLCanvasElement, onLost: () => void): PictureGl | null {
        try {
            const gl = canvas.getContext('webgl2', {
                alpha: true,
                premultipliedAlpha: true,
                antialias: false,
                depth: false,
                stencil: false,
                // The marks' layer copies the picture under a blur or a pixelation
                preserveDrawingBuffer: true,
            });
            if (!gl) return null;
            const r = new PictureGl(gl);
            canvas.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
                r.lost = true;
                onLost();
            });
            return r;
        } catch {
            return null;
        }
    }

    /** A new picture, or the video's next frame (`same`: the same element, a new frame of it). */
    upload(src: Source) {
        const gl = this.gl;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.img);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.generateMipmap(gl.TEXTURE_2D);
        this.source = src;
    }
    get has() {
        return this.source !== null;
    }

    private setLook(look: Look) {
        const key = JSON.stringify(look);
        if (key === this.lookKey) return;
        this.lookKey = key;
        const gl = this.gl;
        const plain = isPlain(look);
        gl.uniform1i(this.u.u_color!, plain ? 0 : 1);
        if (plain) return;
        const p = pipelineOf(look);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.curve);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 256, 1, 0, gl.RED, gl.FLOAT, p.curve);
        gl.activeTexture(gl.TEXTURE0);
        const m = p.m;
        // GLSL matrices are given by column, and the shader does `t * u_m` (a row vector): each of
        // u_m's columns is one of our rows r, g, b
        gl.uniformMatrix3fv(this.u.u_m!, false, [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
        gl.uniform3f(this.u.u_off!, m[3], m[7], m[11]);
    }

    /** Draws the picture on the whole canvas: `src` the geometry's size, `scale` canvas pixels per output pixel. */
    render(src: Size, geometry: Geometry, look: Look, scale: number, background = '') {
        if (this.lost || !this.source) return;
        const gl = this.gl;
        const w = gl.canvas.width;
        const h = gl.canvas.height;
        gl.viewport(0, 0, w, h);
        this.setLook(look);
        const inv = canvasToSource(src, geometry, scale);
        gl.uniformMatrix3fv(this.u.u_inv!, false, [inv[0], inv[1], 0, inv[2], inv[3], 0, inv[4], inv[5], 1]);
        gl.uniform2f(this.u.u_src!, src.w, src.h);
        const m = outputMatrix(src, geometry);
        gl.uniform1f(this.u.u_k!, Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * scale);
        gl.uniform1f(this.u.u_h!, h);
        // Straightened, the corners past the picture stay dark rather than see-through (drawPicture)
        const opaque = background || geometry.angle;
        gl.uniform4f(this.u.u_bg!, 0, 0, 0, opaque ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    dispose() {
        const gl = this.gl;
        gl.deleteTexture(this.img);
        gl.deleteTexture(this.curve);
        gl.deleteProgram(this.prog);
        this.source = null;
    }
}
