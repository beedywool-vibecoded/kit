// Open or closed state of the collapsible cards, remembered per card id on this device.
// Open by default (a card may start folded instead); storage that is missing or throws (private
// mode) just forgets.

import { kitApp } from './kitConfig.ts';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Read when used: the app hands its id to the kit at startup, after this file is loaded
const prefix = () => `${kitApp().id}.card.`;

function store(s?: Store | null): Store | null {
    if (s !== undefined) return s;
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

export function loadOpen(id: string, s?: Store | null, byDefault = true): boolean {
    try {
        const v = store(s)?.getItem(prefix() + id);
        return v === '0' ? false : v === '1' ? true : byDefault;
    } catch {
        return byDefault;
    }
}

// Only a choice that differs from the card's default is stored
export function saveOpen(id: string, open: boolean, s?: Store | null, byDefault = true): void {
    try {
        const st = store(s);
        if (!st) return;
        if (open === byDefault) st.removeItem(prefix() + id);
        else st.setItem(prefix() + id, open ? '1' : '0');
    } catch {
        // the choice lasts for this visit
    }
}
