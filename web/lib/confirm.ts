// A confirmation before any deletion: one shared dialog (ConfirmDialog, mounted once in App.vue).
//   if (!(await confirmDelete('this trip', 'Its flights, stays and lists go with it.'))) return
// The title is built as "<verb> <what>?". When a language can't be put together that way, pass the
// whole question instead: confirmDelete({ title: t('files.deleteQ', { name }) }, …).
// Default words (Delete, Cancel, "This can't be undone.") come from kitText, so a translated app
// gets them in its language.
import { reactive } from 'vue';
import { kt } from './kitText';

export const confirmState = reactive({
    open: false,
    title: '',
    text: '',
    action: '',
    cancel: '',
    danger: true,
    resolve: null as null | ((ok: boolean) => void),
});

// verb: the title's verb when the button says more ("Empty the trash?" with a button "Empty trash")
export function confirmDelete(
    what: string | { title: string },
    text = kt('cantUndo'),
    action = kt('delete'),
    verb = action
): Promise<boolean> {
    // A request already open is refused: one at a time
    confirmState.resolve?.(false);
    return new Promise((resolve) => {
        Object.assign(confirmState, {
            open: true,
            title: typeof what === 'string' ? `${verb} ${what}?` : what.title,
            text,
            action,
            cancel: kt('cancel'),
            danger: true,
            resolve,
        });
    });
}

// Confirming an action that deletes nothing (a normal button, not red)
export function confirmAction(title: string, text: string, action: string, cancel = kt('cancel')): Promise<boolean> {
    confirmState.resolve?.(false);
    return new Promise((resolve) => {
        Object.assign(confirmState, { open: true, title, text, action, cancel, danger: false, resolve });
    });
}

export function answerConfirm(ok: boolean) {
    const r = confirmState.resolve;
    confirmState.resolve = null;
    confirmState.open = false;
    r?.(ok);
}
