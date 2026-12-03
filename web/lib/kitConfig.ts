// What an app hands the kit once, at install (`app.use(BeedyUI, { … })` in main.ts): its identity
// and its mark. The kit's files read it from here instead of importing the app's own `@/app`, so no
// app ever edits a kit file to put its name in. Every word of the kit is in kitText.ts.
import type { Component } from 'vue';
import type { IconName } from '../components/Icon.vue';

export interface KitApp {
    /** Shown in the tab title, notifications and texts ("Parcel home") */
    name: string;
    /** The wordmark at the top of every page: the name in capitals, letter-spaced */
    brand: string;
    /** Prefix of everything kept in localStorage ("parcel.seed", "parcel.mode"…) */
    id: string;
}

// The app's mark: the cookie with one filled glyph (most apps), or the app's own drawing inside the
// cookie (VPS Admin's three lines, Roundbar's ring of dots): a component rendering SVG elements in
// the shape's 100 × 100 box.
export interface KitMark {
    glyph?: IconName;
    /** Degrees: Escale's plane flies at 45° */
    rotate?: number;
    /** Glyph size as a share of the mark (0.5 by default) */
    scale?: number;
    draw?: Component;
}

export interface KitConfig {
    app: KitApp;
    mark?: KitMark;
}

let config: KitConfig = { app: { name: 'App', brand: 'APP', id: 'app' } };

export function configureKit(c: KitConfig) {
    config = c;
}

export const kitApp = () => config.app;
export const kitMark = (): KitMark => config.mark ?? {};
