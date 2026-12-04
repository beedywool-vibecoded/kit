import { describe, it } from 'node:test';
import * as model from './editorModel.ts';
import * as geometry from './editorGeometry.ts';
import assert from 'node:assert/strict';
import {
    angleTo,
    bounds,
    brushFrom,
    brushPoints,
    captionHeight,
    clampView,
    contains,
    corners,
    DEFAULT_PREFS,
    editedName,
    fitView,
    hitTest,
    lightColor,
    makeElement,
    nextId,
    limitSize,
    outputType,
    pinch,
    readPrefs,
    reorder,
    resizeTo,
    scaled,
    thin,
    toLocal,
    toPicture,
    UndoStack,
    update,
    without,
    wrapLines,
    zoomAt,
    type El,
} from './editorModel.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const box = (x: number, y: number, w: number, h: number, rot = 0) => ({ x, y, w, h, rot });
const pic = { w: 1000, h: 800 };

describe('geometry', () => {
    it('goes to the box frame and back, turned', () => {
        const b = box(100, 50, 40, 20, 30);
        const p = { x: 113, y: 61 };
        const back = toPicture(toLocal(p, b), b);
        near(back.x, p.x);
        near(back.y, p.y);
        // A quarter turn: the box's right is the picture's down
        const q = toPicture({ x: 10, y: 0 }, box(0, 0, 40, 20, 90));
        near(q.x, 0);
        near(q.y, 10);
    });
    it('knows the corners and the upright bounds of a turned box', () => {
        const c = corners(box(0, 0, 20, 10, 90));
        near(c[0]!.x, 5);
        near(c[0]!.y, -10);
        const b = bounds(box(0, 0, 20, 10, 90));
        near(b.w, 10);
        near(b.h, 20);
    });
    it('hits the topmost element under a point, turned boxes by their real shape', () => {
        const els = [makeElement('bar', 1, pic, { x: 500, y: 400 }), makeElement('blur', 2, pic, { x: 520, y: 400 })];
        assert.equal(hitTest(els, { x: 520, y: 400 })?.id, 2);
        assert.equal(hitTest(els, { x: 5, y: 5 }), null);
        // A long thin box turned 90°: its old long side no longer counts
        const b = box(100, 100, 200, 10, 90);
        assert.ok(contains(b, { x: 100, y: 190 }));
        assert.ok(!contains(b, { x: 190, y: 100 }));
    });
    it('resizes from the corner around the centre, freely or keeping the shape', () => {
        const b = box(100, 100, 40, 20);
        const free = resizeTo(b, { x: 150, y: 115 }, false);
        near(free.w, 100);
        near(free.h, 30);
        const kept = resizeTo(b, { x: 140, y: 120 }, true);
        near(kept.w / kept.h, 2);
        near(kept.scale, 2);
        // Never below the smallest side
        const tiny = resizeTo(b, { x: 100, y: 100 }, false);
        assert.ok(tiny.w >= 8 && tiny.h >= 8);
    });
    it('turns toward the pointer and holds quarter turns', () => {
        assert.equal(angleTo({ x: 0, y: 0 }, { x: 0, y: -50 }), 0);
        assert.equal(angleTo({ x: 0, y: 0 }, { x: 50, y: 0 }), 90);
        assert.equal(angleTo({ x: 0, y: 0 }, { x: 2, y: -50 }), 0);
        near(angleTo({ x: 0, y: 0 }, { x: 50, y: -50 }), 45);
        assert.equal(Math.abs(angleTo({ x: 0, y: 0 }, { x: 0, y: 50 })), 180);
    });
    it('reads a pinch: moved, spread, turned', () => {
        const r = pinch({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }, { x: 5, y: 25 });
        near(r.scale, 2);
        near(r.turn, 90);
        near(r.dx, 0);
        near(r.dy, 15);
    });
    it('scales an element and what it holds', () => {
        const c = makeElement('caption', 1, pic, { x: 500, y: 400 }) as Extract<El, { kind: 'caption' }>;
        const s = scaled(c, 2);
        near(s.size, c.size * 2);
        near(s.w, c.w * 2);
        const b = brushFrom(
            2,
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
            ],
            10,
            5
        );
        near(scaled(b, 0.5).radius, 5);
    });
    it('zooms around a point and fits the picture in the stage', () => {
        const v = { k: 1, ox: 0, oy: 0 };
        const z = zoomAt(v, { x: 100, y: 100 }, 2);
        // the picture point under (100, 100) stays there
        near((100 - z.ox) / z.k, 100);
        const f = fitView({ w: 2000, h: 1000 }, { w: 432, h: 432 });
        near(f.k, 0.2);
        near(f.oy, (432 - 200) / 2);
        const c = clampView({ k: 1, ox: -5000, oy: 5000 }, { w: 100, h: 100 }, { w: 400, h: 400 });
        assert.equal(c.ox, -20);
        assert.equal(c.oy, 320);
    });
});

describe('the element list', () => {
    const ids = (l: { id: number }[]) => l.map((e) => e.id).join('');
    const list = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    it('moves one in the drawing order, the last drawn in front', () => {
        assert.equal(ids(reorder(list, 2, 'front')), '1342');
        assert.equal(ids(reorder(list, 3, 'back')), '3124');
        assert.equal(ids(reorder(list, 2, 'forward')), '1324');
        assert.equal(ids(reorder(list, 2, 'backward')), '2134');
        assert.equal(ids(reorder(list, 4, 'forward')), '1234');
        assert.equal(ids(reorder(list, 1, 'backward')), '1234');
        assert.equal(ids(reorder(list, 9, 'front')), '1234');
    });
    it('updates, removes and numbers', () => {
        const l = [
            { id: 1, v: 1 },
            { id: 5, v: 1 },
        ];
        assert.deepEqual(update(l, 5, { v: 2 }), [
            { id: 1, v: 1 },
            { id: 5, v: 2 },
        ]);
        assert.equal(ids(without(l, 1)), '5');
        assert.equal(nextId(l), 6);
        assert.equal(nextId([]), 1);
    });
    it('makes new elements where asked, sized from the picture', () => {
        const blur = makeElement('blur', 1, pic, { x: 300, y: 200 });
        assert.equal(blur.x, 300);
        near(blur.w, 240);
        const top = makeElement('caption', 2, pic, { x: 300, y: 200 }, DEFAULT_PREFS, 'top');
        // a top panel spans the picture, at its top, dark text on it
        assert.equal(top.w, 1000);
        near(top.y, top.h / 2);
        assert.equal((top as Extract<El, { kind: 'caption' }>).color, 'black');
        const stamp = makeElement('stamp', 3, pic, { x: 1, y: 1 });
        assert.equal((stamp as Extract<El, { kind: 'stamp' }>).text, 'CENSORED');
        near(stamp.w, 480);
        // An app's own words (Frames: CONFIDENTIAL), the stamp as wide as they need
        const own = makeElement('stamp', 4, pic, { x: 1, y: 1 }, DEFAULT_PREFS, undefined, { stamp: 'CONFIDENTIAL' });
        assert.equal((own as Extract<El, { kind: 'stamp' }>).text, 'CONFIDENTIAL');
        near(own.w, 640);
    });
    it('makes a sticker from the kept sticker, colour and shape', () => {
        const prefs = { ...DEFAULT_PREFS, sticker: 'star', backdrop: 'none' as const, stickerColor: 'error' as const };
        const e = makeElement('sticker', 1, { w: 1000, h: 500 }, { x: 10, y: 20 }, prefs);
        assert.equal(e.kind, 'sticker');
        if (e.kind !== 'sticker') return;
        assert.deepEqual([e.sticker, e.color, e.backdrop], ['star', 'error', 'none']);
        assert.equal(e.w, 110);
    });
    it('keeps a stroke inside its box, so it moves and turns like one', () => {
        const pts = [
            { x: 10, y: 10 },
            { x: 110, y: 60 },
            { x: 60, y: 110 },
        ];
        const b = brushFrom(1, pts, 8, 4);
        near(b.w, 116);
        const back = brushPoints(b);
        back.forEach((p, i) => (near(p.x, pts[i]!.x), near(p.y, pts[i]!.y)));
        const moved = brushPoints({ ...b, x: b.x + 5 });
        near(moved[0]!.x, 15);
    });
    it('thins a slow stroke, keeping its end', () => {
        const t = thin(
            [
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 5, y: 0 },
                { x: 6, y: 0 },
            ],
            4
        );
        assert.deepEqual(
            t.map((p) => p.x),
            [0, 5, 6]
        );
    });
});

describe('undo', () => {
    it('steps back and forth, a new change dropping the steps ahead', () => {
        const u = new UndoStack<number[]>([]);
        assert.equal(u.canUndo, false);
        u.push([1]);
        u.push([1, 2]);
        assert.deepEqual(u.undo(), [1]);
        assert.deepEqual(u.redo(), [1, 2]);
        u.undo();
        u.push([1, 3]);
        assert.equal(u.canRedo, false);
        assert.deepEqual(u.undo(), [1]);
        assert.deepEqual(u.undo(), []);
        assert.equal(u.undo(), null);
    });
    it('takes no step for the same state, and keeps at most its limit', () => {
        const u = new UndoStack<number[]>([1], 3);
        assert.equal(u.push([1]), false);
        for (let i = 2; i < 10; i++) u.push([i]);
        assert.equal(u.past.length, 3);
    });
});

describe('captions', () => {
    const measure = (s: string) => s.length * 10;
    it('wraps words to the width, keeping line breaks', () => {
        assert.deepEqual(wrapLines('one two three', 80, measure), ['one two', 'three']);
        assert.deepEqual(wrapLines('a\n\nb', 80, measure), ['a', '', 'b']);
        assert.deepEqual(wrapLines('abcdefghijkl', 50, measure), ['abcde', 'fghij', 'kl']);
    });
    it('grows with its lines', () => {
        assert.ok(captionHeight(2, 'classic', 40) > captionHeight(1, 'classic', 40));
        assert.ok(captionHeight(1, 'bar', 40) > captionHeight(1, 'plain', 40));
    });
    it('tells light colours from dark ones', () => {
        assert.equal(lightColor('#ffffff'), true);
        assert.equal(lightColor('#000'), false);
        assert.equal(lightColor('#d0bcff'), true);
        assert.equal(lightColor('#6750a4'), false);
    });
});

describe('prefs and output', () => {
    it('reads kept styles, dropping what is wrong', () => {
        assert.deepEqual(readPrefs(null), DEFAULT_PREFS);
        const p = readPrefs({ captionStyle: 'bar', sizeShare: 9, sticker: 'nope', align: 3 });
        assert.equal(p.captionStyle, 'bar');
        assert.equal(p.sizeShare, DEFAULT_PREFS.sizeShare);
        assert.equal(p.align, 'center');
    });
    it('keeps the picture’s size unless a canvas can’t hold it', () => {
        assert.deepEqual(limitSize({ w: 4000, h: 3000 }), { w: 4000, h: 3000, scale: 1 });
        const big = limitSize({ w: 30000, h: 1000 });
        assert.equal(big.w, 16384);
        const huge = limitSize({ w: 15000, h: 15000 });
        assert.ok(huge.w * huge.h <= 120_000_000 + 30000);
    });
    it('names the new file and picks its type', () => {
        assert.equal(outputType('image/jpeg'), 'image/jpeg');
        assert.equal(outputType('image/png'), 'image/webp');
        assert.equal(editedName('Beach.jpg', 'image/jpeg'), 'Beach (edited).jpg');
        assert.equal(editedName('Beach (edited).jpg', 'image/webp'), 'Beach (edited).webp');
        assert.equal(editedName('', 'image/jpeg'), 'Picture (edited).jpg');
        assert.equal(editedName('', 'image/jpeg', 'Photo'), 'Photo (edited).jpg');
    });
});

describe('pen and the frame changing', () => {
    it('makes a pen line in its colour, its points inside the box', () => {
        const { penFrom: pen, brushPoints: pts } = model;
        const e = pen(
            1,
            [
                { x: 10, y: 10 },
                { x: 50, y: 30 },
            ],
            3,
            'primary'
        );
        assert.equal(e.kind, 'pen');
        assert.equal(e.color, 'primary');
        const back = pts(e);
        assert.ok(Math.abs(back[1]!.x - 50) < 1e-9 && Math.abs(back[1]!.y - 30) < 1e-9);
        assert.equal(e.marker, undefined);
    });
    it('makes a highlighter line: a pen marked see-through, kept by a copy', () => {
        const e = model.penFrom(2, [{ x: 0, y: 0 }], 8, 'pc', true);
        assert.equal(e.kind, 'pen');
        assert.equal(e.marker, true);
        assert.equal(JSON.parse(JSON.stringify(e)).marker, true);
    });
    it('reads the highlighter’s size and colour back, with defaults', () => {
        const p = model.readPrefs({ markerShare: 0.05, markerColor: 'error' });
        assert.equal(p.markerShare, 0.05);
        assert.equal(p.markerColor, 'error');
        assert.equal(model.readPrefs({ markerShare: 3 }).markerShare, model.DEFAULT_PREFS.markerShare);
    });
    it('carries elements with a quarter turn: they stay on the same part of the picture', () => {
        const src = { w: 400, h: 200 };
        const el = model.makeElement('bar', 1, { w: 200, h: 200 }, { x: 100, y: 50 });
        const turned = geometry.turn(src, geometry.NO_GEOMETRY, 1);
        const [m] = model.mapElements([el], src, geometry.NO_GEOMETRY, turned);
        assert.ok(Math.abs(m!.x - 150) < 1e-9 && Math.abs(m!.y - 100) < 1e-9);
        assert.equal(m!.rot, 90);
    });
    it('mirrors a drawn line with a flip, and keeps text readable', () => {
        const src = { w: 400, h: 200 };
        const line = model.penFrom(
            1,
            [
                { x: 10, y: 10 },
                { x: 60, y: 40 },
            ],
            2,
            'white'
        );
        const flipped = geometry.flip(src, geometry.NO_GEOMETRY, 'h');
        const [m] = model.mapElements([line], src, geometry.NO_GEOMETRY, flipped);
        const p = model.brushPoints(m as typeof line);
        assert.ok(Math.abs(p[0]!.x - 390) < 1e-6 && Math.abs(p[0]!.y - 10) < 1e-6);
        assert.ok(Math.abs(p[1]!.x - 340) < 1e-6 && Math.abs(p[1]!.y - 40) < 1e-6);
    });
});
