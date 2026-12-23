// The editor is immersive and dark in both themes, like the viewer it opens from (docs/editor.md,
// "Layout"). Its surface, text, buttons and chips keep the app's roles, but taken from the DARK
// tonal-spot scheme of the active seed, so a light-themed app still edits on a dark stage with the
// same accent. The values are set as CSS variables on the editor's root only; nothing else changes.
import { computed, type InjectionKey, type Ref } from 'vue';
import {
    Hct,
    MaterialDynamicColors as C,
    SchemeTonalSpot,
    argbFromHex,
    hexFromArgb,
} from '@material/material-color-utilities';
import { external, seed } from './theme';

type Role = { getArgb(s: unknown): number };
// The app's role names (lib/theme.ts) and the M3 colours they come from
const ROLES: Record<string, Role> = {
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

/** The dark roles of the active seed, as a style object for the editor's root. */
export const darkRoles = computed<Record<string, string>>(() => {
    const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(external.value?.seed ?? seed.value)), true, 0);
    const out: Record<string, string> = { colorScheme: 'dark' };
    for (const [name, role] of Object.entries(ROLES)) out[name] = hexFromArgb(role.getArgb(scheme));
    // styles.css resolves these from the light roles once, on :root: set again here, a dialog opened
    // inside (Stash's save sheet, an app's own) is dark too, its fields raised from the dark surface
    out['--dlg-surface'] = out['--sch']!;
    out['--raise-1'] = out['--schh']!;
    out['--raise-2'] = `color-mix(in srgb, ${out['--on-surface']} 7%, ${out['--schh']})`;
    return out;
});

/** Edge to edge (MediaEditor's `edge`): where a dial's name and number go, over the picture; null: with
 *  the dial. */
export const READOUT: InjectionKey<Readonly<Ref<HTMLElement | null>>> = Symbol('editor readout');
