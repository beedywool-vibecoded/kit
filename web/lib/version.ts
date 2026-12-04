// The app's version and the kit's, put in at build time by the kit's Vite plugin (web/vite.js:
// `define`, read from the app's package.json and the kit's own). Settings → About shows both.
// Without the plugin (a node test, a tool) they fall back to 'dev'.
declare const __KIT_APP_VERSION__: string | undefined;
declare const __KIT_VERSION__: string | undefined;

export const FALLBACK_VERSION = 'dev';

/** The app's version (its web package.json), or 'dev' outside a build. */
export const appVersion = (): string =>
    typeof __KIT_APP_VERSION__ === 'string' && __KIT_APP_VERSION__ ? __KIT_APP_VERSION__ : FALLBACK_VERSION;

/** The version of @beedywool/kit the app was built with, or 'dev' outside a build. */
export const kitVersion = (): string =>
    typeof __KIT_VERSION__ === 'string' && __KIT_VERSION__ ? __KIT_VERSION__ : FALLBACK_VERSION;
