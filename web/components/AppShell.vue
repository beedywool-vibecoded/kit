<script setup lang="ts">
// The shell of every app (Lock, Escale and Parcel's): navigation rail on wide screens; under 760 px a
// bottom bar. The large M3 shape in the middle, which opens the other sections in a menu above it,
// only appears when they don't all fit. Everything an app changes comes in through props, slots and
// CSS variables (see the NavItem type and the slots below): an app never edits this file.
import { useRoute, useRouter } from 'vue-router';
import Icon, { type IconName } from './Icon.vue';
import AppMark from './AppMark.vue';
import M3Shape from './M3Shape.vue';
import { canInstall, install } from '../lib/pwa';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { lockScroll, unlockScroll } from '../lib/scrollLock';
import { online } from '../lib/online';
import { isFramed } from '../lib/frame';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import { darkRoles } from '../lib/editorTheme';
import { usePillGlide } from '../lib/pillGlide';

export interface NavItem {
    to: string;
    label: string;
    /** The label in the bottom bar, where a long word would not fit at 360 px (Forge's "Queue") */
    short?: string;
    /** Optional: a section without one fills the `nav-icon` slot (PoGo Utils' "100") */
    icon?: IconName;
    /**
     * Kept in the phone's bottom bar (default). At most 4 of them: labels stay readable at 360 px.
     * The others (`mobile: false`) open in the hub's menu. When 4 sections or fewer are left (a guest
     * sees fewer), they all go in the bar and there is no hub, whatever this says.
     */
    mobile?: boolean;
    /** Only in the hub's menu, never on the rail nor alone the reason for a hub (Stash's Packs) */
    hubOnly?: boolean;
    /** Other paths that belong to this section: '/p' (and '/p/…'), or a pattern */
    also?: (string | RegExp)[];
    /** News on the pill: a count (shown up to 99+) or a short text; 0 or '' shows nothing */
    badge?: number | string;
    /** The badge's spoken label when "N with news" isn't right ("3 waiting") */
    badgeLabel?: string;
    /** Closed for now (Stash's wellbeing schedule, a lock): a small lock on the pill, muted label */
    closed?: boolean;
    /** Stable key for FLIP when sections reorder (defaults to `to`) */
    id?: string;
}

const props = withDefaults(
    defineProps<{
        nav: NavItem[];
        /**
         * The wordmark: shown unless the app is inside the Launcher (its bar already names the app).
         * `false` hides it (Cadence's inner pages); a string replaces the app's brand.
         */
        brand?: boolean | string;
        /** Keep the top bar even inside the Launcher: the app has its own things in it (slots) */
        topbar?: boolean;
        /** Keep the wordmark inside the Launcher too: an app with an account menu (AccountMenu) in its
         *  top bar, the exception to "no title in the Launcher" */
        launcherBrand?: boolean;
        /** Offline as the app sees it (PoGo Utils: or its API unreachable); default: the browser's */
        offline?: boolean;
        /** Tooltip and label of the offline icon when it says more than "Offline" */
        offlineLabel?: string;
        /** Top bar stays at the top while the page scrolls (Roundbar's Save) */
        stickyTopbar?: boolean;
        /** Something covers the shell (Cadence's full player): no focus, no clicks behind it */
        covered?: boolean;
        /** Phone: the bottom bar floats over the page (a dark pill 16 px from the edges), only the current
         *  section showing its label; the page needs more room under it (the CSS notes below) */
        floatingBar?: boolean;
    }>(),
    {
        brand: true,
        topbar: false,
        launcherBrand: false,
        offline: undefined,
        offlineLabel: '',
        stickyTopbar: false,
        covered: false,
        floatingBar: false,
    }
);

// Inside the Launcher (a frame: only it may frame the app), its own bar already names the app:
// no wordmark here, and no top bar unless it has something else to show (offline, install, the app's)
const inLauncher = isFramed();
const isOffline = computed(() => props.offline ?? !online.value);
const brandText = computed(() => (typeof props.brand === 'string' ? props.brand : kitApp().brand));
const showBrand = computed(() => props.brand !== false && (!inLauncher || props.launcherBrand));
const showTopbar = computed(() => showBrand.value || isOffline.value || canInstall.value || props.topbar);

const route = useRoute();
const router = useRouter();

// A section is current on its own path and the pages under it (/items/3 belongs to /items), and on
// the paths it lists in `also`. Home ('/') is only current on itself.
const under = (path: string, to: string) =>
    to === '/' ? path === '/' : path === to || path.startsWith(`${to.replace(/\/$/, '')}/`);
const isActive = (n: NavItem) =>
    under(route.path, n.to) ||
    (n.also ?? []).some((p) => (typeof p === 'string' ? under(route.path, p) : p.test(route.path)));
const key = (n: NavItem) => n.id ?? n.to;

// 99+ at most (M3 large badge); a text badge is shown as it is
const badgeText = (n: NavItem) =>
    typeof n.badge === 'number' ? (n.badge > 99 ? '99+' : n.badge > 0 ? String(n.badge) : '') : (n.badge ?? '');
const badgeAria = (n: NavItem) => n.badgeLabel ?? kt('withNews', badgeText(n));
const navLabel = (n: NavItem) => (n.closed ? `${n.label}, closed` : undefined);

const railItems = computed(() => props.nav.filter((n) => !n.hubOnly));
// Four sections or fewer: all in the bar, no hub (a guest seeing fewer sections loses the hub too)
const fits = computed(() => railItems.value.length <= 4);
const barItems = computed(() => (fits.value ? railItems.value : railItems.value.filter((n) => n.mobile !== false)));
// The hub's sections, in the nav's order; hub-only ones join them only when there is a hub anyway
const more = computed(() =>
    fits.value || !railItems.value.some((n) => n.mobile === false)
        ? []
        : props.nav.filter((n) => n.hubOnly || n.mobile === false)
);
// The shape in the middle carries the news of the sections it hides
const moreBadge = computed(() => {
    const n = more.value.reduce((sum, m) => sum + (Number(badgeText(m).replace('+', '')) || 0), 0);
    return n > 99 ? '99+' : n ? String(n) : '';
});
const moreActive = computed(() => more.value.some(isActive));
// Bottom bar: half the sections, the central shape (when there is one), the other half
const half = computed(() => Math.ceil(barItems.value.length / 2));
const barLeft = computed(() => barItems.value.slice(0, half.value));
const barRight = computed(() => barItems.value.slice(half.value));

// The hub's menu (M3 Expressive FAB menu, laid out as a grid): a panel rising from the shape, the
// other sections as tiles, four across (three for six or nine, so no row is left with one). It
// holds any number without leaving the screen, and labels sit under their own tile, never on another.
const cols = computed(() => {
    const n = more.value.length;
    return n <= 4 ? n : n === 6 || n === 9 ? 3 : 4;
});

const moreOpen = ref(false);
// The bar stays above the scrim while it fades out (else the shape darkens)
const fanLeaving = ref(false);
const hubBtn = ref<HTMLButtonElement>();
const menu = ref<HTMLElement>();
// For an app that animates the pills itself (Stash's FLIP when sections are reordered)
const railEl = ref<HTMLElement>();
const barEl = ref<HTMLElement>();
defineExpose({ railEl, barEl });
// The floating bar's pill glides from a section to the next
const pillEl = ref<HTMLElement>();
usePillGlide(
    barEl,
    pillEl,
    { items: '.nav-item, .hub-slot', active: '.nav-item.active', on: () => props.floatingBar },
    () => [barItems.value.map(key).join(), barItems.value.find(isActive)?.to].join('|')
);
watch(moreOpen, (v) => (v ? lockScroll() : unlockScroll()));
watch(
    () => route.path,
    () => (moreOpen.value = false)
);
// The hub went away under an open menu (a section hidden, a guest): close it
watch(
    () => more.value.length,
    (n) => !n && closeMenu()
);

// Back (Android's button or gesture, the browser's) closes the menu instead of leaving the page: an
// entry is pushed while it's open, with the router's own state so the router sees the same page
function openMenu() {
    moreOpen.value = true;
    history.pushState({ ...history.state, hubMenu: true }, '');
    void nextTick(() => menu.value?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true }));
}
function closeMenu(refocus = false) {
    if (!moreOpen.value) return;
    moreOpen.value = false;
    if (history.state?.hubMenu) history.back();
    if (refocus) hubBtn.value?.focus({ preventScroll: true });
}
const onPop = () => {
    if (moreOpen.value && !history.state?.hubMenu) moreOpen.value = false;
};
// A section chosen: it takes the menu's history entry, so Back from it returns to the page under
function go(e: MouseEvent, to: string) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
    e.preventDefault();
    const replace = Boolean(history.state?.hubMenu);
    moreOpen.value = false;
    void (replace ? router.replace(to) : router.push(to));
}
// Arrows move between the tiles (Escape is below)
function menuKey(e: KeyboardEvent) {
    const by: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols.value, ArrowUp: -cols.value };
    if (!(e.key in by) || !menu.value) return;
    const items = [...menu.value.querySelectorAll<HTMLElement>('a')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = items[Math.min(items.length - 1, Math.max(0, (i < 0 ? 0 : i) + by[e.key]!))];
    if (!next) return;
    e.preventDefault();
    next.focus();
}
const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && moreOpen.value) closeMenu(true);
};
onMounted(() => {
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPop);
});
onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('popstate', onPop);
    if (moreOpen.value) unlockScroll();
});
</script>

<template>
    <div class="shell" :class="{ floats: floatingBar }">
        <!-- Behind everything: an app's background (VPS Admin's server picture) -->
        <slot name="backdrop" />

        <nav ref="railEl" class="rail" :aria-label="kt('sections')" :inert="covered">
            <RouterLink to="/" class="logo" :aria-label="kt('home', kitApp().name)">
                <AppMark :size="48" />
            </RouterLink>
            <RouterLink
                v-for="n in railItems"
                :key="key(n)"
                :data-flip="key(n)"
                :to="n.to"
                class="nav-item"
                :class="{ active: isActive(n), closed: n.closed }"
                :aria-current="isActive(n) ? 'page' : undefined"
                :aria-label="navLabel(n)"
            >
                <span class="pill st"
                    ><slot name="nav-icon" :item="n" :active="isActive(n)" :size="22"
                        ><Icon v-if="n.icon" :name="n.icon" :filled="isActive(n)" /></slot
                    ><span v-if="n.closed" class="shut"><Icon name="lock" :size="12" filled /></span
                    ><span v-else-if="badgeText(n)" class="badge" :aria-label="badgeAria(n)">{{
                        badgeText(n)
                    }}</span></span
                >
                {{ n.label }}
            </RouterLink>
        </nav>

        <!-- Phone: bottom bar with the large shape in the middle, which opens the other sections in a menu above it -->
        <nav
            ref="barEl"
            class="bar"
            :class="{ lifted: moreOpen || fanLeaving, float: floatingBar }"
            :style="floatingBar ? darkRoles : undefined"
            :aria-label="kt('sections')"
            :inert="covered"
        >
            <span v-if="floatingBar" ref="pillEl" class="glider" aria-hidden="true" />
            <RouterLink
                v-for="n in barLeft"
                :key="key(n)"
                :data-flip="key(n)"
                :to="n.to"
                class="nav-item"
                :class="{ active: isActive(n), closed: n.closed }"
                :aria-current="isActive(n) ? 'page' : undefined"
                :aria-label="navLabel(n)"
            >
                <span class="pill st"
                    ><slot name="nav-icon" :item="n" :active="isActive(n)" :size="22"
                        ><Icon v-if="n.icon" :name="n.icon" :filled="isActive(n)" /></slot
                    ><span v-if="n.closed" class="shut"><Icon name="lock" :size="12" filled /></span
                    ><span v-else-if="badgeText(n)" class="badge" :aria-label="badgeAria(n)">{{
                        badgeText(n)
                    }}</span></span
                >
                <span class="lbl">{{ n.short ?? n.label }}</span>
            </RouterLink>
            <span v-if="more.length" class="hub-slot">
                <button
                    ref="hubBtn"
                    v-tip="moreOpen ? kt('close') : kt('moreSections')"
                    type="button"
                    class="hub"
                    :class="{ open: moreOpen, cur: moreActive }"
                    :aria-expanded="moreOpen"
                    aria-controls="hub-menu"
                    :aria-label="moreOpen ? kt('closeMoreSections') : kt('moreSections')"
                    @click="moreOpen ? closeMenu() : openMenu()"
                >
                    <M3Shape kind="cookie" :size="64" fill="var(--pc)" class="hub-shape" />
                    <Icon name="plus" :size="30" class="hub-icon" />
                    <span
                        v-if="moreBadge && !moreOpen"
                        class="badge hub-badge"
                        :aria-label="kt('withNews', moreBadge)"
                        >{{ moreBadge }}</span
                    >
                </button>
            </span>
            <RouterLink
                v-for="n in barRight"
                :key="key(n)"
                :data-flip="key(n)"
                :to="n.to"
                class="nav-item"
                :class="{ active: isActive(n), closed: n.closed }"
                :aria-current="isActive(n) ? 'page' : undefined"
                :aria-label="navLabel(n)"
            >
                <span class="pill st"
                    ><slot name="nav-icon" :item="n" :active="isActive(n)" :size="22"
                        ><Icon v-if="n.icon" :name="n.icon" :filled="isActive(n)" /></slot
                    ><span v-if="n.closed" class="shut"><Icon name="lock" :size="12" filled /></span
                    ><span v-else-if="badgeText(n)" class="badge" :aria-label="badgeAria(n)">{{
                        badgeText(n)
                    }}</span></span
                >
                <span class="lbl">{{ n.short ?? n.label }}</span>
            </RouterLink>
        </nav>

        <Transition name="fan" @before-leave="fanLeaving = true" @after-leave="fanLeaving = false">
            <div v-if="moreOpen" class="scrim" @click.self="closeMenu()">
                <nav
                    id="hub-menu"
                    ref="menu"
                    class="hub-menu"
                    :aria-label="kt('moreSections')"
                    :style="{ '--cols': cols }"
                    @keydown="menuKey"
                >
                    <!-- Plain links: RouterLink would navigate before go() can take the menu's history entry -->
                    <a
                        v-for="(n, k) in more"
                        :key="key(n)"
                        :href="router.resolve(n.to).href"
                        class="hm-item st"
                        :class="{ active: isActive(n), closed: n.closed }"
                        :style="{ '--d': `${k * 25}ms` }"
                        :aria-current="isActive(n) ? 'page' : undefined"
                        :aria-label="navLabel(n)"
                        @click="go($event, n.to)"
                    >
                        <span class="hm-tile"
                            ><slot name="nav-icon" :item="n" :active="isActive(n)" :size="26"
                                ><Icon v-if="n.icon" :name="n.icon" :size="26" :filled="isActive(n)" /></slot
                            ><span v-if="n.closed" class="shut"><Icon name="lock" :size="12" filled /></span
                            ><span v-else-if="badgeText(n)" class="badge" :aria-label="badgeAria(n)">{{
                                badgeText(n)
                            }}</span></span
                        >
                        <span class="hm-lbl">{{ n.label }}</span>
                    </a>
                </nav>
            </div>
        </Transition>

        <div class="main-col" :inert="covered">
            <header v-if="showTopbar" class="topbar" :class="{ sticky: stickyTopbar }">
                <!-- The wordmark: an app that animates it per page (Cadence) fills this slot itself -->
                <slot name="brand" :shown="showBrand" :text="brandText"
                    ><span v-if="showBrand" class="brand">{{ brandText }}</span></slot
                >
                <span
                    v-if="isOffline"
                    v-tip="offlineLabel || kt('offline')"
                    class="offline-dot"
                    role="img"
                    :aria-label="offlineLabel || kt('offline')"
                    ><Icon name="offline" :size="22" filled
                /></span>
                <!-- The app's quiet status next to the brand (a server switcher, a private-mode icon, a chip) -->
                <slot name="topbar" />
                <span class="spacer" />
                <!-- The app's actions at the end of the bar (Widgets, Undo / Save) -->
                <slot name="topbar-end" />
                <button v-if="canInstall" type="button" class="btn btn-tonal st mobile-install" @click="install">
                    <Icon name="download" :size="18" /> {{ kt('installApp') }}
                </button>
            </header>

            <main class="content">
                <slot />
            </main>
        </div>

        <!-- Over every page: FABs, a mini player, upload bubbles, a side panel (WidgetBar) -->
        <slot name="overlay" />

        <!-- A native shell draws the page under a transparent status bar: this band, as tall as the
             status bar (0 in a browser and an installed PWA, whose bar is painted by the OS in
             theme-color), keeps scrolled content from showing under the clock -->
        <div class="status-band" aria-hidden="true" />
    </div>
</template>

<style scoped>
/* Extension points (set them on :root or on .shell from the app's own CSS, never here):
   --page-gutter        side padding of the page on a computer (32 px; Cadence widens it)
   --content-max        widest the content gets (1340 px; Cadence 2400 px)
   --shell-bottom-space extra room under the last row, so a FAB or a docked player never covers it
   With `floating-bar`, what else sits above the bar is the app's to raise, on :root under 760 px:
   --fab-bottom-phone (100 px), --snackbar-bottom-phone (100 px), --snackbar-bottom-fab-phone (172 px)
   --main-overflow-x    `clip` when the app's pages may poke out sideways (VPS Admin, Roundbar) */
.shell {
    display: flex;
    min-height: 100vh;
}
.rail {
    position: sticky;
    top: 0;
    height: 100vh;
    flex: 0 0 96px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    /* A native shell draws under the status bar (edge to edge): the inset keeps the logo clear.
       It is 0 in a browser tab and an installed PWA, so their layout doesn't change. */
    padding: calc(20px + env(safe-area-inset-top)) 0 20px;
    border-right: 1px solid var(--sch);
    /* Many sections on a short window: the rail scrolls, not the page */
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
}
.logo {
    margin-bottom: 18px;
    display: grid;
    border-radius: 24px;
}
.nav-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 80px;
    padding: 4px 0;
    color: var(--on-sv);
    font-size: 12px;
    font-weight: 500;
    text-decoration: none;
}
.pill {
    position: relative;
    width: 56px;
    height: 32px;
    border-radius: 16px;
    display: grid;
    place-items: center;
    transition: background 0.2s var(--ease);
}
/* M3 large badge: on the top end corner of the icon */
.badge {
    position: absolute;
    top: 2px;
    left: calc(50% + 4px);
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 8px;
    background: var(--error);
    color: var(--on-error);
    font-size: 11px;
    font-weight: 600;
    line-height: 16px;
    text-align: center;
    font-variant-numeric: tabular-nums;
}
/* A closed section: a small lock where the badge would be, in the tertiary container */
.shut {
    position: absolute;
    top: 0;
    left: calc(50% + 4px);
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: var(--tc);
    color: var(--on-tc);
}
.nav-item.closed:not(.active) {
    color: color-mix(in srgb, var(--on-sv) 70%, transparent);
}
.nav-item.active {
    color: var(--on-surface);
    font-weight: 600;
}
.nav-item.active .pill {
    background: var(--secc);
    color: var(--on-secc);
}
.main-col {
    flex: 1;
    min-width: 0;
    overflow-x: var(--main-overflow-x, visible);
    padding: calc(24px + env(safe-area-inset-top)) var(--page-gutter, 32px) calc(48px + var(--shell-bottom-space, 0px));
}
.content {
    max-width: var(--content-max, 1340px);
}
.topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    /* As tall as an icon button: the offline icon appearing never moves the page */
    min-height: 40px;
    margin-bottom: 20px;
}
/* Stays in reach while the page scrolls: it spans the gutter, on the page's own surface */
.topbar.sticky {
    position: sticky;
    top: 0;
    z-index: 20;
    margin: calc(-24px - env(safe-area-inset-top)) calc(-1 * var(--page-gutter, 32px)) 20px;
    padding: calc(16px + env(safe-area-inset-top)) var(--page-gutter, 32px) 12px;
    background: var(--surface);
}
.status-band {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    /* Under the hub's scrim (28), above the page and its sticky bars */
    z-index: 27;
    height: env(safe-area-inset-top);
    background: var(--surface);
    pointer-events: none;
}
.brand {
    font-size: 30px;
    font-weight: 500;
    letter-spacing: 0.14em;
    margin-right: 8px;
}
.spacer {
    flex: 1;
}
.mobile-install {
    display: none;
}
.bar,
.scrim {
    display: none;
}
/* Phone: the rail gives way to a bottom bar, the large shape in the middle */
@media (max-width: 760px) {
    .rail {
        display: none;
    }
    .bar {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 10;
        display: flex;
        align-items: center;
        height: calc(64px + env(safe-area-inset-bottom));
        padding: 6px 0 env(safe-area-inset-bottom);
        background: var(--sc);
    }
    /* Hub menu open: the bar goes above the scrim, under the menus (z-index 30+) */
    .bar.lifted {
        z-index: 29;
    }
    .bar .nav-item {
        width: auto;
        flex: 1;
        min-width: 0;
        gap: 2px;
        padding: 0;
        font-size: 11px;
    }
    .bar .pill {
        width: 52px;
        height: 30px;
    }
    .hub-slot {
        flex: 0 0 84px;
        display: grid;
        place-items: center;
    }
    /* Floating (`floating-bar`): a dark pill over the page, in both themes; the current section's label
       on the pill that glides (lib/pillGlide.ts), the others' for screen readers only */
    .bar.float {
        left: 16px;
        right: 16px;
        bottom: max(16px, calc(env(safe-area-inset-bottom) + 8px));
        max-width: 440px;
        height: 68px;
        margin: 0 auto;
        padding: 0 12px;
        box-sizing: border-box;
        justify-content: space-between;
        border-radius: 34px;
        background: var(--sc);
        box-shadow: 0 6px 20px rgb(0 0 0 / 0.28);
    }
    .glider {
        position: absolute;
        inset: 0;
        background: var(--primary);
        pointer-events: none;
    }
    .bar.float .nav-item {
        position: relative;
        flex: none;
        flex-direction: row;
        justify-content: center;
        gap: 0;
        min-width: 44px;
        height: 44px;
        border-radius: 22px;
        color: var(--on-surface);
        font-size: 14px;
        transition: color 0.2s var(--ease);
    }
    .bar.float .nav-item.active {
        flex: 0 1 auto;
        min-width: 0;
        gap: 6px;
        padding: 0 16px 0 14px;
        color: var(--on-primary);
    }
    .bar.float .pill,
    .bar.float .nav-item.active .pill {
        flex: none;
        width: 24px;
        height: 44px;
        border-radius: 22px;
        overflow: visible;
        background: none;
        color: inherit;
    }
    .bar.float .badge,
    .bar.float .shut {
        top: 4px;
        left: 14px;
    }
    .bar.float .lbl {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        animation: lbl-in 0.25s var(--ease) both;
    }
    .bar.float .nav-item:not(.active) .lbl {
        position: absolute;
        width: 1px;
        height: 1px;
        clip-path: inset(50%);
        animation: none;
    }
    .bar.float .hub-slot {
        flex: none;
        width: 52px;
    }
    .bar.float .hub {
        margin: 0 -6px;
        scale: 0.8;
        filter: none;
    }
    .bar.float .hub:active {
        scale: 0.74;
    }
    @keyframes lbl-in {
        from {
            opacity: 0;
        }
    }
    /* The shape overflows above the bar */
    .hub-badge {
        top: 6px;
        left: auto;
        right: 4px;
    }
    .hub {
        position: relative;
        display: grid;
        place-items: center;
        width: 64px;
        height: 64px;
        margin-top: -26px;
        padding: 0;
        border: none;
        background: none;
        cursor: pointer;
        border-radius: 50%;
        filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.35));
        transition: scale 0.2s var(--ease, ease);
    }
    .hub > * {
        grid-area: 1 / 1;
    }
    .hub-shape {
        transition: rotate 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .hub-icon {
        color: var(--on-pc);
        transition: rotate 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .hub.open .hub-shape {
        rotate: 90deg;
    }
    .hub.open .hub-icon {
        rotate: 45deg;
    }
    .hub:active {
        scale: 0.92;
    }
    /* Section opened from the hub menu: small dot under the shape */
    .hub.cur::after {
        content: '';
        position: absolute;
        bottom: -9px;
        left: 50%;
        width: 6px;
        height: 6px;
        margin-left: -3px;
        border-radius: 3px;
        background: var(--primary);
    }
    .scrim {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 28;
        background: rgba(0, 0, 0, 0.45);
    }
    /* The hub's menu: a panel rising from the shape (its top is 26 px above the 64 px bar), 16 px
     clear of it, 12 px from the screen's sides at most, scrolling inside if a short screen asks */
    .hub-menu {
        position: absolute;
        left: 50%;
        bottom: calc(var(--hub-top, 90px) + 16px + env(safe-area-inset-bottom));
        display: grid;
        /* Tiles up to 88 px: a short list makes a small panel, a long one shrinks them to fit */
        grid-template-columns: repeat(var(--cols), minmax(0, 88px));
        gap: 4px;
        width: max-content;
        max-width: calc(100% - 24px);
        max-height: calc(100dvh - var(--hub-top, 90px) - 32px - env(safe-area-inset-bottom));
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 12px;
        border-radius: 28px;
        background: var(--sc);
        box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
        translate: -50% 0;
        transform-origin: 50% 100%;
        transition:
            scale 0.42s cubic-bezier(0.34, 1.4, 0.64, 1),
            translate 0.42s cubic-bezier(0.34, 1.4, 0.64, 1),
            opacity 0.2s var(--ease);
    }
    .hm-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        min-width: 0;
        padding: 10px 2px 8px;
        border-radius: 20px;
        color: var(--on-surface);
        font-size: 12px;
        font-weight: 600;
        line-height: 1.25;
        text-align: center;
        text-decoration: none;
        transition:
            opacity 0.32s var(--ease-decel) var(--d),
            translate 0.32s var(--ease-decel) var(--d);
    }
    .hm-item.closed:not(.active) {
        color: color-mix(in srgb, var(--on-surface) 70%, transparent);
    }
    .hm-tile {
        position: relative;
        display: grid;
        place-items: center;
        width: 56px;
        height: 56px;
        border-radius: 18px;
        background: var(--sch);
        color: var(--on-surface);
        transition:
            border-radius 0.2s var(--ease),
            background 0.2s var(--ease);
    }
    .hm-tile .shut {
        top: -4px;
        left: auto;
        right: -4px;
    }
    .hm-item:active .hm-tile {
        border-radius: 28px;
    }
    .hm-item.active .hm-tile {
        background: var(--secc);
        color: var(--on-secc);
    }
    .hm-lbl {
        max-width: 100%;
        overflow-wrap: anywhere;
    }
    /* Opening: the panel grows from the shape on a spring, the tiles rise in one after another;
     closing: a quick fade */
    .fan-enter-from,
    .fan-leave-to {
        opacity: 0;
    }
    .fan-enter-from .hub-menu {
        opacity: 0;
        scale: 0.6;
        translate: -50% 40px;
    }
    .fan-enter-from .hm-item {
        opacity: 0;
        translate: 0 10px;
    }
    .fan-leave-to .hub-menu {
        opacity: 0;
        scale: 0.94;
        transition-duration: 0.18s;
        transition-timing-function: var(--ease);
    }
    .fan-leave-active .hm-item {
        transition: none;
    }
    .fan-enter-active,
    .fan-leave-active {
        transition: opacity 0.3s var(--ease);
    }
    .fan-leave-active {
        transition-duration: 0.2s;
    }
    /* 96: above the bottom bar */
    .main-col {
        padding: calc(16px + env(safe-area-inset-top)) 16px calc(96px + var(--shell-bottom-space, 0px));
    }
    .floats {
        --hub-top: 88px;
    }
    .floats .main-col {
        padding-bottom: calc(116px + env(safe-area-inset-bottom) + var(--shell-bottom-space, 0px));
    }
    .topbar.sticky {
        margin: calc(-16px - env(safe-area-inset-top)) -16px 20px;
        padding: calc(12px + env(safe-area-inset-top)) 16px 12px;
    }
    .brand {
        font-size: 22px;
    }
    .mobile-install {
        display: inline-flex;
    }
}
@media (prefers-reduced-motion: reduce) {
    .bar.float .lbl {
        animation: none;
    }
    .hub-menu,
    .hm-item,
    .hub-shape,
    .hub-icon {
        transition: none;
    }
}
.offline-dot {
    display: inline-grid;
    place-items: center;
    width: 40px;
    height: 40px;
    color: var(--error);
}
</style>
