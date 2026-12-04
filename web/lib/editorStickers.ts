// MediaEditor's stickers: each app brings its own set (MediaEditor's `stickers`; none: no Stickers row).
// Glyph stickers (`glyphStickers`, Stash's) are icon font ligatures the kit draws on an M3 shape in a
// colour, both chosen in the sticker's options. Art stickers (Frames' journal set) are drawn by the
// app: its component for the buttons, its `draw` on the canvas; a chosen one keeps Markup's sticker
// row (a tap swaps it). The ids are what the elements hold; the glyphs must be in the app's font subset.
import type { Component } from 'vue';
import type { StickerEl } from './editorModel';

export interface StickerChoice {
    id: string;
    label: string;
    /** a glyph sticker's ligature (its id by default) */
    glyph?: string;
}
export interface StickerGroup {
    /** the group's name (read out; a divider shows between groups) */
    label: string;
    stickers: StickerChoice[];
}
export interface StickerArt {
    /** draws a sticker's button: gets its `id` */
    component: Component;
    /** draws the sticker on the canvas, centred on 0, 0 (already turned), `e.w` × `e.h` */
    draw: (g: CanvasRenderingContext2D, e: StickerEl) => void;
}
export interface StickerSet {
    groups: StickerGroup[];
    /** the app draws its stickers; none: glyphs on a shape, in a colour */
    art?: StickerArt;
}

/** A set of glyph stickers, the ligatures of the app's icon font, in one group. */
export function glyphStickers(list: readonly (string | StickerChoice)[], label = ''): StickerSet {
    const auto = (g: string) => {
        const s = g.replace(/_/g, ' ');
        return s.charAt(0).toUpperCase() + s.slice(1);
    };
    const stickers = list.map((c) => (typeof c === 'string' ? { id: c, label: auto(c), glyph: c } : c));
    return { groups: [{ label, stickers }] };
}

// The open editor's set (one editor at a time): what the canvas draws
let active: StickerSet | null = null;
export const setActiveStickers = (s: StickerSet | null) => (active = s);
export const activeStickers = () => active;

/** Every sticker of a set, in order */
export const allStickers = (s: StickerSet | null | undefined): StickerChoice[] =>
    s ? s.groups.flatMap((g) => g.stickers) : [];
/** The glyph a sticker shows ('' when the set doesn't hold it: nothing is drawn) */
export function glyphOf(s: StickerSet | null | undefined, id: string): string {
    const c = allStickers(s).find((x) => x.id === id);
    return c ? (c.glyph ?? c.id) : '';
}
