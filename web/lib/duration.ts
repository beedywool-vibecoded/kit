// Durations as text, to the second, in the app's words: "1d 2h 30m 15s" by default, "1 j 2 h 30 min
// 15 s" once an app hands its own units to kitText (Forge). No DOM and no Vue: node tests import it.
import { kt } from './kitText.ts';

const pad = (n: number) => String(n).padStart(2, '0');

/** Hours and minutes: "1h 30m" (kitText `hoursMinutes` gets "1:30", so French can say "1 h 30"). */
export const hm = (h: number, m: number) => kt('hoursMinutes', `${h}:${pad(m)}`);

/** Minutes (to the second: 90.5 = 1h 30m 30s) as "1d 2h 30m 15s". */
export function minutesLabel(min: number): string {
    const total = Math.round(Math.abs(min) * 60);
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (!d && h && m && !s) return hm(h, m);
    const parts: string[] = [];
    if (d) parts.push(kt('unitDays', String(d)));
    if (h) parts.push(kt('unitHours', String(h)));
    if (m || (!parts.length && !s)) parts.push(kt('unitMinutes', String(m)));
    if (s) parts.push(kt('unitSeconds', String(s)));
    return parts.join(' ');
}

/** Hours (to the second) as "2d", "6h", "1h 30m". */
export const hoursLabel = (h: number) =>
    h > 0 && h % 24 === 0 ? kt('unitDays', String(h / 24)) : minutesLabel(h * 60);
