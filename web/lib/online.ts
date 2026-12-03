// Online or not, for the red offline icon in the header (AppShell) and for pages that adapt.
import { ref } from 'vue';

export const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
if (typeof window !== 'undefined') {
    window.addEventListener('online', () => (online.value = true));
    window.addEventListener('offline', () => (online.value = false));
}
