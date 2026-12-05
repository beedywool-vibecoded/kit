// @beedywool/kit: the install an app does once, in main.ts, before mounting:
//
//   app.use(kit, { app: APP, mark: { glyph: 'parcel' }, icons: ICONS, router, theme: { launcher: {} } });
//
// It hands the kit the app's identity, mark and icons, then starts what every app runs (theme, PWA,
// tooltips, scrolling rows) and the optional features the app switched on (app lock, Launcher link).
// Components and lib modules are imported by path: '@beedywool/kit/components/M3Dialog.vue',
// '@beedywool/kit/lib/ui'. An app never edits a kit file: what differs between apps is an option
// here, a prop, a slot, a CSS variable or a kitText word.
import type { Plugin } from 'vue';
import type { Router } from 'vue-router';
import { configureKit, type KitApp, type KitMark, type KitSettings } from './lib/kitConfig';
import { registerIcons, type IconMap } from './lib/icons';
import { setKitText, type KitTextKey, type KitText } from './lib/kitText';
import { initTheme, type ThemeConfig } from './lib/theme';
import { initPWA } from './lib/pwa';
import { vTip } from './lib/tooltip';
import { initHScroll } from './lib/hscroll';
import { initAppLock } from './lib/applock';
import { configureApi, type ApiConfig } from './lib/api';
import { initLauncherLink, type LauncherLinkOptions } from './lib/launcherLink';
import { initLauncherPath } from './lib/launcherPath';
import { reloadOnStaleChunks } from './lib/staleChunks';
import { configureAppUpdater, type AppUpdater } from './lib/appUpdate';

export interface KitOptions {
    /** Name, wordmark and storage prefix */
    app: KitApp;
    /** The app's mark: a filled glyph in the cookie, or its own drawing */
    mark?: KitMark;
    /** The app's own icon names and remaps of kit names (web/src/icons.ts) */
    icons?: IconMap;
    /** Words in another language (the kit is in English): strings, or functions read at render */
    text?: Partial<Record<KitTextKey, KitText>>;
    /** Theme storage key, default seed and mode, Launcher hello, extra roles */
    theme?: ThemeConfig;
    /** The API client's base, headers, error reading and hooks */
    api?: ApiConfig;
    /** The router: tab titles from meta.title, stale-chunk reloads, the Launcher's links and paths */
    router?: Router;
    /** Service worker and install prompt. false: none (an app without sw.js) */
    pwa?: false | { sw?: string };
    /** Optional: the app lock (PIN, biometrics). Off unless the app has it */
    lock?: boolean;
    /** Optional: send this app's notifications through the Launcher (also set theme.launcher.relay).
     *  Off unless the app has notifications; following a tapped notification's path is always on */
    launcherLink?: LauncherLinkOptions | boolean;
    /** The settings page's kit cards: sign-in, push, media (components/SettingsPage.vue) */
    settings?: Omit<KitSettings, 'lock'>;
    /** Optional: where a native shell's new versions come from (lib/appUpdate.ts, githubReleaseUpdater
     *  in lib/updateSource.ts). About checks with it instead of the service worker. Usually with
     *  `pwa: false` and `settings: { appCard: false }` */
    updates?: AppUpdater;
}

export const kit: Plugin<[KitOptions]> = {
    install(app, o) {
        configureKit({ app: o.app, mark: o.mark, settings: { ...o.settings, lock: Boolean(o.lock) } });
        if (o.icons) registerIcons(o.icons);
        if (o.text) setKitText(o.text);
        if (o.api) configureApi(o.api);
        configureAppUpdater(o.updates);
        // Theme first: the first paint already has the right colors (and the Launcher's, in its frame)
        initTheme(o.theme);
        if (o.pwa !== false) initPWA(o.pwa || {});
        if (o.lock) initAppLock();
        const router = o.router;
        if (router) {
            reloadOnStaleChunks(router);
            initLauncherPath(router);
            // A tapped notification always opens its page; linking the account is the opt-in part
            initLauncherLink(
                router,
                o.launcherLink ? (o.launcherLink === true ? {} : o.launcherLink) : { link: false }
            );
            router.afterEach((to) => {
                const name = o.app.name;
                document.title = typeof to.meta.title === 'string' ? `${to.meta.title} · ${name}` : name;
            });
        }
        app.directive('tip', vTip);
        initHScroll();
    },
};

export { configureKit, kitApp, kitMark, kitSettings } from './lib/kitConfig';
export type { KitApp, KitMark, KitConfig, KitSettings } from './lib/kitConfig';
export { appVersion, kitVersion } from './lib/version';
export type { SettingsTab } from './lib/settingsTabs';
export { registerIcons, BASE_ICONS } from './lib/icons';
export type { IconMap, IconName, IconRegistry, SvgIcon } from './lib/icons';
export { kt, setKitText } from './lib/kitText';
export type { KitTextKey, KitText } from './lib/kitText';
export type { ThemeConfig } from './lib/theme';
export type { ApiConfig } from './lib/api';
export type { AppUpdater, AppUpdateFound } from './lib/appUpdate';
export { githubReleaseUpdater, compareVersions } from './lib/updateSource';
