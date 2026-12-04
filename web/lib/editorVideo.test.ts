import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCut, clock, isTrimmed, jobLine, videoRequest, videoWork } from './editorVideo.ts';
import { NO_GEOMETRY, turn } from './editorGeometry.ts';
import { NO_LOOK, NO_ADJUST } from './editorColor.ts';

const src = { w: 320, h: 240 };
const cut = { duration: 3, start: 0, end: 3, mute: false, cover: null };

describe('video cut', () => {
    it('keeps the cut inside the video and at least half a second long', () => {
        assert.deepEqual(cleanCut({ ...cut, start: -1, end: 9 }), { ...cut });
        const c = cleanCut({ ...cut, start: 2.9, end: 2.95 });
        assert.ok(c.end - c.start >= 0.5 - 1e-9);
        assert.ok(c.end <= 3);
        assert.equal(cleanCut({ ...cut, start: 1, end: 2, cover: 0.2 }).cover, 1);
    });
    it('knows what the server must do', () => {
        assert.equal(videoWork(cut, src, NO_GEOMETRY, NO_LOOK), 'none');
        assert.equal(videoWork({ ...cut, mute: true }, src, NO_GEOMETRY, NO_LOOK), 'mute');
        assert.equal(videoWork({ ...cut, cover: 1 }, src, NO_GEOMETRY, NO_LOOK), 'cover');
        assert.equal(videoWork({ ...cut, start: 1, mute: true }, src, NO_GEOMETRY, NO_LOOK), 'encode');
        assert.equal(videoWork(cut, src, turn(src, NO_GEOMETRY, 1), NO_LOOK), 'encode');
        assert.equal(videoWork(cut, src, NO_GEOMETRY, { ...NO_LOOK, filter: 'mono' }), 'encode');
        assert.ok(isTrimmed({ ...cut, end: 2 }));
    });
    it('sends nothing for what did not change', () => {
        const r = videoRequest('copy', { ...cut, start: 1, end: 2.5 }, src, NO_GEOMETRY, NO_LOOK);
        assert.deepEqual(r, { mode: 'copy', start: 1, end: 2.5, mute: false, cover: null, geometry: null, look: null });
        const g = videoRequest(
            'replace',
            cut,
            src,
            { ...NO_GEOMETRY, crop: { x: 10.4, y: 0, w: 100.2, h: 80 } },
            {
                ...NO_LOOK,
                adjust: { ...NO_ADJUST, warmth: 20 },
            }
        );
        assert.deepEqual(g.geometry?.crop, { x: 10, y: 0, w: 100, h: 80 });
        assert.equal(g.look?.adjust.warmth, 20);
    });
    it('writes times and job lines', () => {
        assert.equal(clock(75.43), '1:15.4');
        assert.equal(clock(3725, false), '1:02:05');
        assert.equal(jobLine({ state: 'working', step: 'encoding', progress: 0.42 }), 'Making the video: 42 %');
        assert.equal(jobLine({ state: 'queued', step: null, progress: 0 }), 'Waiting for the server…');
    });
});
