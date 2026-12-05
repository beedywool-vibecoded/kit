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

/**
 * What the settings page (components/SettingsPage.vue) shows of the kit's own cards. Given once at
 * install (`settings`); the page's props of the same names win over it.
 */
export interface KitSettings {
    /** The app has sign-in: Account and, for admins, Admin. Default true */
    auth?: boolean;
    /** PushControl's base ('/push') when the app sends notifications; leave out when it sends none */
    push?: string;
    /** What the app's notifications are for, under their switch (PushControl's `about`) */
    pushAbout?: string;
    /** What "Show details" adds when on (PushControl's `detailsHint`); leave out for the kit's words */
    pushDetailsHint?: string;
    /** "Show details" on for a device that hasn't subscribed yet (PushControl's `detailsDefault`).
     *  Default false; the server's `notifyRouter({ detailsDefault })` should say the same */
    pushDetailsDefault?: boolean;
    /** The side by side setting in Appearance (an app with MediaViewer or MediaEditor) */
    media?: boolean;
    /** The seed color in Appearance. Default true; false when the app's colors come from elsewhere
     *  (Roundbar: the device's theme), its own row then goes in the page's `appearance` slot */
    seed?: boolean;
    /** The App card (installing as a PWA, how updates come). Default true; false for a native shell */
    appCard?: boolean;
    /** Personal API tokens in Account (the server passes `tokens` to createServer); off by default */
    tokens?: boolean;
    /** The app lock card; set by the install's `lock` */
    lock?: boolean;
}

export interface KitConfig {
    app: KitApp;
    mark?: KitMark;
    settings?: KitSettings;
}

let config: KitConfig = { app: { name: 'App', brand: 'APP', id: 'app' } };

export function configureKit(c: KitConfig) {
    config = c;
}

export const kitApp = () => config.app;
export const kitMark = (): KitMark => config.mark ?? {};
export const kitSettings = (): KitSettings => config.settings ?? {};
