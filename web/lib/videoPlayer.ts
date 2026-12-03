// The video player's pure parts (components/player/M3Player.vue in Frames and Stash): times as people
// read them, what a key does, where the buffer reaches, the slider's value from a pointer, and the
// volume kept on this device. Named videoPlayer in the kit: Cadence's lib/player.ts is its audio
// player and stays in that app. Kept apart from the component so they can be tested without a browser.
import { kitApp } from './kitConfig.ts';

/** 83 -> "1:23", 3723 -> "1:02:03"; `like` (the duration) adds the hour when the video has one. */
export function formatTime(sec: number, like = 0): string {
    const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = String(s % 60).padStart(2, '0');
    if (h || like >= 3600) return `${h}:${String(m).padStart(2, '0')}:${r}`;
    return `${m}:${r}`;
}

/** The slider's spoken value: "1:23 of 10:05" (just the time while the length is unknown). `of`
 *  words the length (the player passes kitText's, so a translated app reads its own). */
export function timeText(t: number, duration: number, of = (total: string) => `of ${total}`): string {
    return Number.isFinite(duration) && duration > 0
        ? `${formatTime(t, duration)} ${of(formatTime(duration))}`
        : formatTime(t);
}

export type KeyAction =
    | { do: 'toggle' }
    | { do: 'seek'; by: number }
    | { do: 'to'; fraction: number }
    | { do: 'volume'; by: number }
    | { do: 'mute' }
    | { do: 'fullscreen' };

export interface KeyInput {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
}

/** What a key does to the player (null: not the player's, let it through). The YouTube keys. */
export function keyAction(e: KeyInput): KeyAction | null {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    switch (k) {
        case ' ':
        case 'k':
            return { do: 'toggle' };
        case 'j':
            return { do: 'seek', by: -10 };
        case 'l':
            return { do: 'seek', by: 10 };
        case 'ArrowLeft':
            return { do: 'seek', by: -5 };
        case 'ArrowRight':
            return { do: 'seek', by: 5 };
        case 'ArrowUp':
            return { do: 'volume', by: 0.05 };
        case 'ArrowDown':
            return { do: 'volume', by: -0.05 };
        case 'm':
            return { do: 'mute' };
        case 'f':
            return { do: 'fullscreen' };
        case 'Home':
            return { do: 'to', fraction: 0 };
        case 'End':
            return { do: 'to', fraction: 1 };
    }
    if (/^[0-9]$/.test(k)) return { do: 'to', fraction: Number(k) / 10 };
    return null;
}

export type Ranges = readonly (readonly [number, number])[];

/** The ranges of a TimeRanges (video.buffered) as plain pairs. */
export function rangesOf(r: TimeRanges): [number, number][] {
    return Array.from({ length: r.length }, (_, i) => [r.start(i), r.end(i)]);
}

/** Where the loaded part around `t` ends (t itself when nothing is loaded there). A small gap
 *  before t still counts: a seek lands a few frames into its range. */
export function bufferedEnd(ranges: Ranges, t: number, slack = 0.25): number {
    let end = t;
    for (const [a, b] of ranges) if (a - slack <= end && b > end) end = b;
    return end;
}

/** The share of the video loaded ahead of `t` (0..1), for the slider's buffered part. */
export function bufferedFraction(ranges: Ranges, t: number, duration: number): number {
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    return clamp01(bufferedEnd(ranges, t) / duration);
}

export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** The slider's value (0..1) at a pointer's x, inside a track from `left`, `width` wide. */
export function fractionAt(x: number, left: number, width: number): number {
    return width > 0 ? clamp01((x - left) / width) : 0;
}

/** A double tap's third of the player: back, forward, or the middle. */
export function tapSide(x: number, left: number, width: number): 'back' | 'forward' | 'middle' {
    const f = fractionAt(x, left, width);
    return f < 1 / 3 ? 'back' : f > 2 / 3 ? 'forward' : 'middle';
}

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/** 1 -> "Normal", 1.5 -> "1.5×" (`normal`: the word for 1, kitText's in the player) */
export const speedLabel = (r: number, normal = 'Normal') => (r === 1 ? normal : `${r}×`);

export interface Level {
    height?: number;
    bitrate?: number;
}

/** A quality level's name: its height ("720p"), else its bitrate. */
export function levelLabel(l: Level, unknown = 'Unknown'): string {
    if (l.height) return `${l.height}p`;
    if (l.bitrate) return `${Math.round(l.bitrate / 1000)} kb/s`;
    return unknown;
}

export interface LevelChoice {
    /** the level's index, as the source loader numbers them */
    i: number;
    label: string;
}

/** The quality menu: the highest first. None when every level reads the same (several bitrates of
 *  one height): a menu of identical rows helps no one. */
export function levelChoices(levels: readonly Level[], unknown = 'Unknown'): LevelChoice[] {
    const ls = levels.map((l, i) => ({ i, label: levelLabel(l, unknown), h: l.height ?? 0 }));
    if (new Set(ls.map((l) => l.label)).size < 2) return [];
    return ls.sort((a, b) => b.h - a.h || a.i - b.i).map(({ i, label }) => ({ i, label }));
}

// ---- Pluggable sources (M3Player's `load-source`) ----
// The player plays a URL by itself. A stream the browser can't play (HLS through hls.js in Stash)
// goes through the app's loader, so no app needs a library it doesn't use to build.

/** What the player plays: `src`, and the app's own name for its type (`kind`, read by its loader). */
export interface PlayerSource {
    kind?: string;
    src: string;
}

export interface SourceContext {
    video: HTMLVideoElement;
    source: PlayerSource;
    /** Where to start, in seconds (a quality change, a retry, Sync's spot); negative: the start */
    startAt: number;
    /** The quality levels once known; the menu shows when they can be told apart */
    setLevels: (levels: readonly Level[]) => void;
    /** A fatal error the loader could not recover from: the player shows its error card */
    fail: () => void;
}

/** A source the loader took: it has attached it to the video itself. */
export interface SourceHandle {
    /** The source changed or the player went away */
    destroy?: () => void;
    /** A level from the menu (-1: automatic) */
    setLevel?: (i: number) => void;
    /** Each jump is a load: scrubbing waits for the release instead of showing the frames */
    streaming?: boolean;
    /** The loader reports its own errors (and may recover): the video's error events are ignored */
    ownErrors?: boolean;
}

/** Takes the source (a handle) or leaves it to the player (null). */
export type SourceLoader = (ctx: SourceContext) => Promise<SourceHandle | null | undefined | void>;

// ---- Sync (Stash): the app's own playback sharing, driven from outside the player ----

/** What an app syncing playback hands the player, read at each render (pass a reactive object). */
export interface PlayerSync {
    /** Watching someone else drive: no controls, a read-only progress line, no keys or taps */
    following: boolean;
    /** Driving: each jump reaches everyone, so scrubbing waits for the release */
    leading?: boolean;
    /** A start held for the others: it shows as loading (the loader, the pause icon), not paused */
    holding?: boolean;
    /** Another wait the loader shows (reactive reads inside count) */
    held?: () => boolean;
    /** Play or pause pressed during a hold: the start is called off */
    cancelHold?: () => void;
    /** Where a stream should start loading (following: where the driver is); negative: the start */
    startAt?: () => number;
}

export interface PlayerPrefs {
    volume: number;
    muted: boolean;
}
// Read when used: the app hands its id to the kit at startup
const key = () => `${kitApp().id}.player`;

/** The volume and mute kept on this device (defaults when nothing is kept or storage is off). */
export function parsePrefs(raw: string | null): PlayerPrefs {
    const out: PlayerPrefs = { volume: 1, muted: false };
    if (!raw) return out;
    try {
        const p = JSON.parse(raw) as Partial<PlayerPrefs>;
        if (typeof p.volume === 'number' && p.volume >= 0 && p.volume <= 1) out.volume = p.volume;
        if (typeof p.muted === 'boolean') out.muted = p.muted;
    } catch {
        // a broken value: the defaults
    }
    return out;
}
export function readPrefs(): PlayerPrefs {
    try {
        return parsePrefs(localStorage.getItem(key()));
    } catch {
        return parsePrefs(null);
    }
}
export function savePrefs(p: PlayerPrefs) {
    try {
        localStorage.setItem(key(), JSON.stringify({ volume: Math.round(p.volume * 100) / 100, muted: p.muted }));
    } catch {
        // kept for this visit only
    }
}
