// Shared snackbar, driven from any view.
import { reactive } from 'vue';

export interface SnackAction {
    label: string;
    run: () => void;
}

export const snackbar = reactive({
    text: '',
    error: false,
    id: 0,
    action: '',
    onAction: null as null | (() => void),
    sticky: false,
});

// sticky: stays until replaced (progress messages such as "Opening over Bluetooth")
export function toast(text: string, error = false, action?: SnackAction | null, sticky = false) {
    snackbar.text = text;
    snackbar.error = error;
    snackbar.action = action?.label ?? '';
    snackbar.onAction = action?.run ?? null;
    snackbar.sticky = sticky;
    snackbar.id++;
}

// An app whose pages already explain some refusals (Stash: a section a lock or the wellbeing schedule
// closed shows its own page) silences those snackbars here, once, at start: return true to drop it.
let quiet: (e: unknown) => boolean = () => false;
export function quietErrors(filter: (e: unknown) => boolean) {
    quiet = filter;
}

// Server errors are written for people (design.md §14): their message is shown as is. The app's
// ApiError extends Error, so the kit needs no import of the app's api module.
export function toastError(e: unknown) {
    if (quiet(e)) return;
    toast(e instanceof Error ? e.message : String(e), true);
}

/** Runs an action with a pending flag, a snackbar on success (`done`) and on failure. */
export async function run(pending: { value: boolean }, fn: () => Promise<unknown>, done?: string) {
    pending.value = true;
    try {
        await fn();
        if (done) toast(done);
    } catch (e) {
        toastError(e);
    } finally {
        pending.value = false;
    }
}
