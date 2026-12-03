// Material You on the web: the whole palette is derived from one seed color with the
// same tonal-spot scheme Android uses for wallpaper colors.
//
// What an app may change is passed once to initTheme() (see ThemeConfig): the storage key, the
// default seed, the Launcher handshake, extra roles written from the same scheme (VPS Admin's dark
// code surface). Seed names are kitText words. Nothing else differs between apps.
import {
    DynamicScheme,
    Hct,
    MaterialDynamicColors as C,
    SchemeTonalSpot,
    argbFromHex,
    hexFromArgb,
} from '@material/material-color-utilities';
import { ref, watch } from 'vue';
import { kitApp } from './kitConfig';
import { kt, type KitTextKey } from './kitText';

const SEED_HEX = {
    violet: '#6750A4',
    teal: '#006A6A',
    blue: '#0061A4',
    rose: '#984061',
    green: '#386A20',
    orange: '#8B5000',
    red: '#B3261E',
    indigo: '#4355B9',
    olive: '#5B6300',
    slate: '#5B5F72',
} as const;
export type SeedId = keyof typeof SEED_HEX;

// Seed names are words like any other: kitText's seedViolet, seedTeal… (setKitText in another language)
const SEED_TEXT = {
    violet: 'seedViolet',
    teal: 'seedTeal',
    blue: 'seedBlue',
    rose: 'seedRose',
    green: 'seedGreen',
    orange: 'seedOrange',
    red: 'seedRed',
    indigo: 'seedIndigo',
    olive: 'seedOlive',
    slate: 'seedSlate',
} as const satisfies Record<SeedId, KitTextKey>;

export type ThemeMode = 'system' | 'dark' | 'light';

export interface ThemeConfig {
    /** localStorage prefix: "<key>.seed", "<key>.mode". Default: the app's id (kitConfig). Pass the old
     * one when it differs (PoGo Utils "pogo", VPS Admin "vpsadmin") so people keep their choice. */
    storageKey?: string;
    /** The seed before anyone chooses one */
    defaultSeed?: string;
    /** The mode before anyone chooses one; an app without the choice keeps 'system' (Roundbar) */
    defaultMode?: ThemeMode;
    /**
     * Inside the Launcher's frame: follow its theme, and say hello. `false` for the Launcher itself.
     * `notifications`: where this app turns them on (the Launcher opens it on its own: a frame can't
     * ask); `relay`: its server can send them through the Launcher (lib/launcherLink.ts). Leave both
     * out for an app that sends none.
     */
    launcher?: false | { notifications?: string; relay?: boolean };
    /** More CSS variables from the same scheme, after the M3 roles (dark code blocks in light mode…) */
    extraRoles?: (scheme: DynamicScheme, dark: boolean, seed: string) => Record<string, string>;
}

let cfg: ThemeConfig = {};
const storageKey = () => cfg.storageKey ?? kitApp().id;

// Kept as a list for Settings → Appearance; `name` is a getter so a language switch shows live
export const SEEDS = (Object.keys(SEED_HEX) as SeedId[]).map((id) => ({
    id,
    hex: SEED_HEX[id],
    get name() {
        return kt(SEED_TEXT[id]);
    },
}));

export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

function load(key: string, def: string): string {
    try {
        return localStorage.getItem(key) ?? def;
    } catch {
        return def;
    }
}
function save(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // private mode: the choice just lasts for this visit
    }
}

// Filled from storage by initTheme(), before the first paint
export const seed = ref<string>(SEED_HEX.violet);
export const mode = ref<ThemeMode>('system');

const ROLES: Record<string, (typeof C)[keyof typeof C]> = {
    '--surface': C.surface,
    '--scc': C.surfaceContainerLowest,
    '--scl': C.surfaceContainerLow,
    '--sc': C.surfaceContainer,
    '--sch': C.surfaceContainerHigh,
    '--schh': C.surfaceContainerHighest,
    '--primary': C.primary,
    '--on-primary': C.onPrimary,
    '--pc': C.primaryContainer,
    '--on-pc': C.onPrimaryContainer,
    '--secc': C.secondaryContainer,
    '--on-secc': C.onSecondaryContainer,
    '--tertiary': C.tertiary,
    '--on-tertiary': C.onTertiary,
    '--tc': C.tertiaryContainer,
    '--on-tc': C.onTertiaryContainer,
    '--error': C.error,
    '--on-error': C.onError,
    '--ec': C.errorContainer,
    '--on-ec': C.onErrorContainer,
    '--on-surface': C.onSurface,
    '--on-sv': C.onSurfaceVariant,
    '--outline': C.outline,
    '--outline-v': C.outlineVariant,
};

// One role's color in a scheme, as #rrggbb (the library types roles loosely)
export const tone = (scheme: DynamicScheme, role: unknown) =>
    hexFromArgb((role as { getArgb(s: DynamicScheme): number }).getArgb(scheme));

// The scheme of any seed, for an app that paints something else than itself (Roundbar's device)
export function schemeFor(hex: string, dark: boolean): DynamicScheme {
    return new SchemeTonalSpot(Hct.fromInt(argbFromHex(isHex(hex) ? hex : SEED_HEX.violet)), dark, 0);
}

// Theme shared by the Launcher (beedywool-vibecoded/launcher, docs/theme-sharing.md): inside its frame
// the app follows the launcher's seed and mode, live, and its own settings are kept but not used
// (Settings shows "Controlled by an external source"). Opened directly, nothing changes.
export const external = ref<{ seed: string; mode: ThemeMode } | null>(null);
const activeSeed = () => external.value?.seed ?? seed.value;
const activeMode = () => external.value?.mode ?? mode.value;

const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function isDark(): boolean {
    const m = activeMode();
    return m === 'dark' || (m === 'system' && (media?.matches ?? true));
}

export function applyTheme() {
    const dark = isDark();
    const scheme = schemeFor(activeSeed(), dark);
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    for (const [name, role] of Object.entries(ROLES)) root.style.setProperty(name, tone(scheme, role));
    for (const [name, value] of Object.entries(cfg.extraRoles?.(scheme, dark, activeSeed()) ?? {}))
        root.style.setProperty(name, value);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tone(scheme, C.surface));
}

export function initTheme(config: ThemeConfig = {}) {
    cfg = config;
    const key = storageKey();
    const stored = load(`${key}.seed`, config.defaultSeed ?? SEED_HEX.violet);
    seed.value = isHex(stored) ? stored : SEED_HEX.violet;
    const m = load(`${key}.mode`, config.defaultMode ?? 'system');
    mode.value = m === 'dark' || m === 'light' ? m : 'system';
    applyTheme();
    media?.addEventListener('change', () => activeMode() === 'system' && applyTheme());
    if (config.launcher !== false) initThemeBridge(config.launcher ?? {});
    watch(external, applyTheme);
    watch([seed, mode], () => {
        // A seed being typed (a hex field) is applied only once it is whole
        if (!isHex(seed.value)) return;
        save(`${key}.seed`, seed.value);
        save(`${key}.mode`, mode.value);
        applyTheme();
    });
}

// Only the page framing this app can send it a theme, and only the launcher may frame it
// (frame-ancestors, LAUNCHER_ORIGIN on the server). Anything malformed is ignored.
function initThemeBridge(hello: { notifications?: string; relay?: boolean }) {
    if (typeof window === 'undefined' || window.parent === window) return;
    window.addEventListener('message', (e) => {
        if (e.source !== window.parent) return;
        const d = e.data as { type?: unknown; v?: unknown; shared?: unknown; seed?: unknown; mode?: unknown } | null;
        if (!d || d.type !== 'launcher:theme' || d.v !== 1) return;
        if (d.shared === true && isHex(d.seed) && (d.mode === 'system' || d.mode === 'light' || d.mode === 'dark'))
            external.value = { seed: d.seed, mode: d.mode };
        else if (d.shared === false) external.value = null;
    });
    window.parent.postMessage(
        {
            type: 'launcher:hello',
            v: 1,
            ...(hello.notifications ? { notifications: hello.notifications } : {}),
            ...(hello.relay ? { relay: 1 } : {}),
        },
        '*'
    );
}
