// The strip of small pictures in the media viewer, shown or not: the person's choice in Settings →
// Appearance (ViewerStripSetting), kept on this device (`<app id>.viewer.strip`), shown by default.
// Without it, a post of several pictures has its dots back (`group.dots` of MediaViewer's `overlay`).
import { computed, ref } from 'vue';
import { kitApp } from './kitConfig';

const key = () => `${kitApp().id}.viewer.strip`;
const choice = ref<boolean | null>(null);
export const viewerStrip = computed<boolean>({
    get() {
        if (choice.value === null) {
            let off = false;
            try {
                off = localStorage.getItem(key()) === 'off';
            } catch {
                // storage off: the default
            }
            choice.value = !off;
        }
        return choice.value;
    },
    set(on) {
        choice.value = on;
        try {
            if (on) localStorage.removeItem(key());
            else localStorage.setItem(key(), 'off');
        } catch {
            // kept for this visit only
        }
    },
});
