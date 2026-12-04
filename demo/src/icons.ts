// The demo's own icon names, on top of the kit's (lib/icons.ts). `npm run icons` builds the font
// subset from both into src/assets/fonts.
import type { IconMap } from '@beedywool/kit';

export const ICONS = {
    widgets: 'widgets',
    video: 'movie',
    location: 'location_on',
    // The editor's demo stickers (glyphStickers)
    favorite: 'favorite',
    pets: 'pets',
    mood: 'mood',
    celebration: 'celebration',
} as const satisfies IconMap;

declare module '@beedywool/kit/lib/icons' {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface IconRegistry extends Record<keyof typeof ICONS, true> {}
}
