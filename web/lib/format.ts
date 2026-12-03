// Formatting: durations, countdowns, times, relative dates and sizes. English (en-GB order, 24 h
// clock) by default; an app with a language switch hands its locale (`setFormatLocale`) and its
// words (kitText: `minAgo`, `unitDays`…) once at startup, and both are read on every call, so a
// switch while the app runs shows at the next render (Forge). App-only formats (prices, miles,
// docker image names) stay in the app, in its own file next to this one.
import { ref } from 'vue';
import { kt } from './kitText';
import { hm } from './duration';

// One shared clock for every countdown on screen, ticking each second
export const now = ref(Date.now());
setInterval(() => (now.value = Date.now()), 1000);

let localeOf: () => string = () => 'en-GB';

/** The locale dates are written in: a string, or a getter for an app whose language changes. */
export function setFormatLocale(locale: string | (() => string)) {
    localeOf = typeof locale === 'function' ? locale : () => locale;
}

type Kind = 'time' | 'dayTime' | 'date' | 'full';
const OPTIONS: Record<Kind, Intl.DateTimeFormatOptions> = {
    time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    dayTime: { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    date: { day: 'numeric', month: 'short', year: 'numeric' },
    full: {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    },
};
// Intl formats are slow to build: one per locale and kind, kept
const fmts = new Map<string, Intl.DateTimeFormat>();
function fmt(kind: Kind): Intl.DateTimeFormat {
    const locale = localeOf();
    const k = `${locale}:${kind}`;
    let f = fmts.get(k);
    if (!f) fmts.set(k, (f = new Intl.DateTimeFormat(locale, OPTIONS[kind])));
    return f;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** 21:30 today, "Tue 18 Nov, 21:30" another day. */
export function clockTime(ms: number): string {
    const d = new Date(ms);
    return sameDay(d, new Date()) ? fmt('time').format(d) : fmt('dayTime').format(d);
}

export function dateOnly(ms: number): string {
    return fmt('date').format(new Date(ms));
}

/** "Thu 19 Nov 2026, 21:04": the whole moment, for a tooltip under a relative date. */
export function fullDate(ms: number): string {
    return fmt('full')
        .format(new Date(ms))
        .replace(/^(\w+),/, '$1');
}

/** 90 -> "1h 30m", 1440 -> "1d", 15 -> "15m" */
export { hoursLabel, minutesLabel } from './duration';

const pad = (n: number) => String(n).padStart(2, '0');

/** Remaining time as a clock: "1d 04:12:09", "04:12:09", "12:09". */
export function countdown(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const clock = h || d ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
    return d ? `${kt('unitDays', String(d))} ${clock}` : clock;
}

/** Short remaining time for lists: "2h 14m", "3d 4h", "45s". */
export function shortLeft(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    if (s < 60) return kt('unitSeconds', String(s));
    const min = Math.ceil(s / 60);
    if (min < 60) return kt('unitMinutes', String(min));
    const h = Math.floor(min / 60);
    if (h < 24) return hm(h, min % 60);
    return `${kt('unitDays', String(Math.floor(h / 24)))} ${kt('unitHours', String(h % 24))}`;
}

export function ago(ms: number | null | undefined): string {
    if (!ms) return kt('never');
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 45) return kt('justNow');
    const m = Math.round(s / 60);
    if (m < 60) return kt('minAgo', String(m));
    const h = Math.round(m / 60);
    if (h < 24) return kt('hoursAgo', String(h));
    const d = Math.round(h / 24);
    if (d < 30) return d === 1 ? kt('yesterday') : kt('daysAgo', String(d));
    return dateOnly(ms);
}

/** Time until a future moment: "in 3 days", "in 5 h". */
export function inTime(ms: number): string {
    const s = Math.round((ms - Date.now()) / 1000);
    if (s <= 0) return kt('expired');
    const h = Math.round(s / 3600);
    if (h < 1) return kt('inMinutes', String(Math.max(1, Math.round(s / 60))));
    if (h < 48) return kt('inHours', String(h));
    return kt('inDays', String(Math.round(h / 24)));
}

/** 1536 -> "1.5 KB", 0 -> "0 B" (units of 1024, the way Google Drive counts its 15 GB). Was copied
 *  in Cadence, Frames and Stash. */
export function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n;
    let u = -1;
    while (v >= 1024 && u < units.length - 1) {
        v /= 1024;
        u++;
    }
    return `${v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${units[u]}`;
}

/** used / max, kept in 0..1 (a progress bar's value; a missing or zero limit reads as empty). */
export const fraction = (used: number | null | undefined, max: number | null | undefined) =>
    used && max ? Math.min(1, Math.max(0, used / max)) : 0;
