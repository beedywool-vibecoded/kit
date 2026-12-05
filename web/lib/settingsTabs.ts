// The settings page's tabs (components/SettingsPage.vue): which ones a person sees and how a tab maps
// to its address. Same order in every app: General, the app's own tabs, Account (an app with
// sign-in), Admin (admins only; the server checks again on every /api/admin request). The tab
// lives in the address, /settings/<tab>, so links and the Launcher's /settings keep working.
// Pure functions: node tests run them without Vue.
import type { Component } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import type { IconName } from './icons.ts';

/** One of the app's own tabs (Sources, Storage, Wellbeing…), between General and Account. */
export interface SettingsTab {
    /** In the address: /settings/<id>. Not 'general', 'account' or 'admin' ('account' is allowed in an
     *  app without the kit's sign-in, `auth: false`, for its own sign-in: VPS Admin's panel) */
    id: string;
    label: string;
    /** A shorter label for a phone, where the tabs share 360 px ("Wellbeing" → "Health") */
    short?: string;
    icon: IconName;
    /** What the tab shows; without it, the page's `tab-<id>` slot */
    component?: Component;
    /** A count beside the label (something waiting there) */
    badge?: number;
}

export const GENERAL = 'general';
export const ACCOUNT = 'account';
export const ADMIN = 'admin';
/** The kit's own tabs: an app's tab can't take one of these ids. */
export const KIT_TAB_IDS: readonly string[] = [GENERAL, ACCOUNT, ADMIN];

export interface TabRules {
    /** The ids of the app's own tabs, in order */
    appTabs: readonly string[];
    /** The app has sign-in (false: no Account, no Admin) */
    auth: boolean;
    /** The signed-in person, when there is one */
    user: { admin: boolean } | null;
    /** Only these tabs, of the ones above (Stash while all of it is closed: Wellbeing alone) */
    only?: readonly string[];
}

/** The tabs this person sees, in order. */
export function visibleSettingsTabs(r: TabRules): string[] {
    // Without the kit's sign-in, an app with its own (VPS Admin's panel) may name a tab 'account'
    const own = r.appTabs.filter((id) => !KIT_TAB_IDS.includes(id) || (!r.auth && id === ACCOUNT));
    const out = [GENERAL, ...own];
    if (r.auth && r.user) out.push(ACCOUNT);
    if (r.auth && r.user?.admin) out.push(ADMIN);
    return r.only ? out.filter((id) => r.only!.includes(id)) : out;
}

const trim = (base: string) => base.replace(/\/+$/, '');

/** The tab an address opens: /settings → General, /settings/<id>, or an old ?tab=<id>.
 *  A tab this person can't see (Admin for a member, an old id) opens General (or the first tab shown,
 *  when `only` leaves General out). */
export function tabFromPath(path: string, base: string, visible: readonly string[], queryTab?: unknown): string {
    const b = trim(base);
    const rest = path.startsWith(`${b}/`) ? path.slice(b.length + 1).split('/')[0] : '';
    const id = rest ? decodeURIComponent(rest) : typeof queryTab === 'string' ? queryTab : '';
    if (visible.includes(id)) return id;
    return visible.includes(GENERAL) ? GENERAL : (visible[0] ?? GENERAL);
}

/** True for the page's own address (/settings), where no tab is named. */
export function isBasePath(path: string, base: string): boolean {
    return trim(path) === trim(base);
}

/** The address of a tab: General is the page's own address. */
export function pathForTab(id: string, base: string): string {
    const b = trim(base);
    return id === GENERAL ? b : `${b}/${encodeURIComponent(id)}`;
}

/**
 * The key App.vue gives the current page (and the router's scrollBehavior compares): a route with
 * `meta.tabs` (the settings page, `/settings/:tab?`) keeps one key across its tabs, so switching a
 * tab glides inside the page instead of replacing it. Any other route: its path.
 */
export function pageKey(route: Pick<RouteLocationNormalizedLoaded, 'path' | 'meta' | 'matched'>): string {
    if (route.meta.tabs) return route.matched[route.matched.length - 1]?.path ?? route.path;
    return route.path;
}
