import type { Plugin } from 'vite';

export interface KitPluginOptions {
    /** The package.json whose version Settings → About shows, from the Vite root ('package.json'). */
    appPackage?: string;
}

/** Serves and emits the files the kit puts in the app's public folder (/sw-kit.js) and puts the app's
 *  and the kit's versions in the build (lib/version.ts). */
export declare function kitPlugin(opts?: KitPluginOptions): Plugin;
/** The `define` entries for lib/version.ts: the app's version and the kit's, as JSON strings. */
export declare function versionDefines(root: string, opts?: KitPluginOptions): Record<string, string>;
export default kitPlugin;
