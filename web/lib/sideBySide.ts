// Side by side or stacked: the media viewer's details and the media editor's tools beside the picture,
// or under it. The person's choice in Settings → Appearance (SideBySideSetting), kept on this device
// (`<app id>.sideBySide`):
// - Automatic: side by side when the screen is wide enough and not tall and narrow: from the layout's
//   desktop width (the viewer 1100 px, the editor 900 px, as before), and from 600 px when the screen
//   is at least 4/5 as wide as it is tall: an open foldable (≈ 0.83 to 1.2), a tablet or a phone on its
//   side; a tablet held upright (3/4 or narrower) stays stacked. A fold the browser reports with the
//   hinge upright (Viewport Segments API) always splits on it, the picture on one side.
// - Always: side by side from 600 px whatever the shape (narrower, the picture would have no room).
// - Never: stacked, except from 1100 px, where a stacked layout leaves the controls stretched across
//   a wide screen and the picture squeezed: the desktop layout stays there.
// A tabletop fold (hinge across) keeps the stacked layout, split on the hinge (the layouts read lib/fold.ts).
import { computed, onBeforeUnmount, ref, type ComputedRef } from 'vue';
import { kitApp } from './kitConfig';
import { readFold, type Fold } from './fold';
import { decideSide, SIDE_BY_SIDE, type SideBySide } from './sideBySideRule';

export { decideSide, SIDE_BY_SIDE, type SideBySide };

const key = () => `${kitApp().id}.sideBySide`;
const choice = ref<SideBySide | null>(null);
function read(): SideBySide {
    if (choice.value === null) {
        let v: string | null = null;
        try {
            v = localStorage.getItem(key());
        } catch {
            // storage off: the default
        }
        choice.value = (SIDE_BY_SIDE as readonly string[]).includes(v ?? '') ? (v as SideBySide) : 'auto';
    }
    return choice.value;
}
/** The person's choice (reactive) */
export const sideBySide = computed<SideBySide>({
    get: read,
    set: (v) => {
        choice.value = v;
        try {
            if (v === 'auto') localStorage.removeItem(key());
            else localStorage.setItem(key(), v);
        } catch {
            // kept for this visit only
        }
    },
});

// The viewport's size and fold, one listener for every layout using them
const size = ref({ w: 0, h: 0, fold: null as Fold | null });
let users = 0;
const measure = () => (size.value = { w: window.innerWidth, h: window.innerHeight, fold: readFold() });

/** The viewport's size and fold, kept up to date while a component uses it. */
export function useViewport() {
    if (typeof window !== 'undefined') {
        if (users++ === 0) {
            measure();
            window.addEventListener('resize', measure);
        }
        onBeforeUnmount(() => {
            if (--users === 0) window.removeEventListener('resize', measure);
        });
    }
    return size;
}

/** Side by side now, for a layout whose desktop width is `wide` (the viewer 1100, the editor 900). */
export function useSideBySide(wide: number): ComputedRef<boolean> {
    const v = useViewport();
    return computed(() => decideSide(sideBySide.value, v.value.w, v.value.h, wide, v.value.fold));
}
