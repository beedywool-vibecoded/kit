// The editor's video side, as plain helpers (tested without a browser): the cut, the cover frame,
// what is sent to the server (`/api/edit/:id/video`, server/src/edit/), and whether anything changed.
// The video itself is cut and re-encoded on the server with ffmpeg (docs/editor.md says why).
import { cleanCrop, frameSize, isPlainGeometry, type Geometry, type Size } from './editorGeometry.ts';
import { cleanLook, isPlain, type Look } from './editorColor.ts';
import { kt } from './kitText.ts';

export interface VideoCut {
    duration: number;
    start: number;
    end: number;
    mute: boolean;
    /** the cover frame (seconds in the original), null: unchanged */
    cover: number | null;
}

/** The shortest cut kept, seconds */
export const MIN_CUT = 0.5;
const round = (v: number) => Math.round(v * 1000) / 1000;

/** A cut inside the video, at least MIN_CUT long (shorter videos: all of it). */
export function cleanCut(c: VideoCut): VideoCut {
    const d = Math.max(0, c.duration);
    const min = Math.min(MIN_CUT, d);
    let start = Math.min(Math.max(0, c.start), Math.max(0, d - min));
    let end = Math.min(d, Math.max(c.end, start + min));
    if (end - start < min) start = Math.max(0, end - min);
    start = round(start);
    end = round(end);
    const cover = c.cover === null ? null : round(Math.min(end, Math.max(start, c.cover)));
    return { duration: d, start, end, mute: c.mute, cover };
}

export const isTrimmed = (c: VideoCut) => c.start > 0.01 || c.end < c.duration - 0.01;

/** What the server must do: re-encode (a cut, the picture changed), only drop the sound, or only take a cover. */
export function videoWork(c: VideoCut, src: Size, g: Geometry, look: Look): 'encode' | 'mute' | 'cover' | 'none' {
    if (isTrimmed(c) || !isPlainGeometry(src, g) || !isPlain(look)) return 'encode';
    if (c.mute) return 'mute';
    if (c.cover !== null) return 'cover';
    return 'none';
}

export interface VideoRequest {
    mode: 'replace' | 'copy';
    start: number;
    end: number;
    mute: boolean;
    cover: number | null;
    geometry: Geometry | null;
    look: Look | null;
}
/** The body of POST /api/edit/:id/video. */
export function videoRequest(mode: 'replace' | 'copy', c: VideoCut, src: Size, g: Geometry, look: Look): VideoRequest {
    const cut = cleanCut(c);
    const geometry = isPlainGeometry(src, g)
        ? null
        : { ...g, crop: cleanCrop(g.crop ? roundRect(g.crop) : null, frameSize(src, g.rot90)) };
    return {
        mode,
        start: cut.start,
        end: cut.end,
        mute: cut.mute,
        cover: cut.cover,
        geometry,
        look: isPlain(look) ? null : cleanLook(look),
    };
}
const roundRect = (r: { x: number; y: number; w: number; h: number }) => ({
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.w),
    h: Math.round(r.h),
});

/** 75.4 → "1:15.4" (tenths while cutting), 3725 → "1:02:05.0". */
export function clock(sec: number, tenths = true): string {
    const t = Math.max(0, sec);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    const ss = tenths ? (Math.floor(s * 10) / 10).toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export interface Job {
    state: 'queued' | 'working' | 'done' | 'failed';
    step: 'reading' | 'encoding' | 'saving' | null;
    progress: number;
    detail?: string;
}
/** A job's line while it runs ("Encoding: 42 %"). */
export function jobLine(j: Job): string {
    if (j.state === 'queued') return kt('edWaitingServer');
    if (j.step === 'reading') return kt('edReadingVideo');
    if (j.step === 'saving') return kt('edSaving');
    return kt('edMakingVideo', String(Math.round(Math.min(1, Math.max(0, j.progress)) * 100)));
}
