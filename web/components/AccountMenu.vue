<script setup lang="ts">
// The signed-in account at the end of a bar (an editor's, the top bar's), the way Google shows its
// own: the picture, or the initial. A tap opens a card under it: who is signed in, and, with
// `storage`, each connected storage and its space (none that isn't connected) (Telegram has no limit; Nextcloud and Google
// Drive show the account's own allowance, from storageRouter({ space: true })), a star by the one
// new files go to first when the server keeps a favorite; then the BlackLight account and Settings.
// Nothing without sign-in (AUTH=none: there's no account).
// The card is a popover (top layer) placed with `position: fixed` from the button, like M3Menu.
// `settings`: where Settings goes (default /settings).
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { session } from '../lib/api';
import { formatBytes } from '../lib/format';
import { kt } from '../lib/kitText';
import { loadStorage, PROVIDER_NAME, storage as status, storageError, type Provider } from '../lib/storage';
import Icon, { type IconName } from './Icon.vue';
import LoadSwap from './LoadSwap.vue';
import M3Grow from './M3Grow.vue';
import ProgressBar from './ProgressBar.vue';
import SkeletonBlock from './SkeletonBlock.vue';

const props = withDefaults(defineProps<{ storage?: boolean; settings?: string }>(), {
    storage: false,
    settings: '/settings',
});

const router = useRouter();
const user = computed(() => (session.noAuth ? null : session.user));
const name = computed(() => user.value?.name || user.value?.email || '');
const initial = computed(() => (name.value || '?').slice(0, 1).toUpperCase());
// A picture that doesn't load (an address gone stale): the initial instead of a broken image
const broken = ref('');
const picture = computed(() => (user.value?.picture && broken.value !== user.value.picture ? user.value.picture : ''));

const ICON: Record<Provider, IconName> = { drive: 'storage', telegram: 'send', nextcloud: 'cloud' };
// The space comes only from a server started with storageRouter({ space: true }); apps may also have
// declared these fields on the connection types, so they are read here without redeclaring them
type Space = { used?: number | null; limit?: number | null; error?: string | null };

interface Place {
    id: Provider;
    name: string;
    icon: IconName;
    favorite: boolean;
    error: string;
    /** 0–1 when the account has a limit */
    share: number | null;
    line: string;
}
const places = computed<Place[]>(() => {
    const s = status.value;
    if (!s) return [];
    const out: Place[] = [];
    for (const id of ['nextcloud', 'drive', 'telegram'] as Provider[]) {
        const a = s[id]?.account as Space | null | undefined;
        if (!a) continue;
        const used = typeof a.used === 'number' ? a.used : null;
        const limit = typeof a.limit === 'number' && a.limit > 0 ? a.limit : null;
        let line = '';
        if (id === 'telegram') line = kt('accountUnlimited');
        else if (used !== null && limit !== null)
            line = kt('accountSpaceUsed', `${formatBytes(used)} ${kt('ofTotal', formatBytes(limit))}`);
        else if (used !== null) line = kt('accountSpaceUsed', formatBytes(used));
        out.push({
            id,
            name: PROVIDER_NAME[id],
            icon: ICON[id],
            favorite: s.favorite === id,
            error: a.error ?? '',
            share: used !== null && limit !== null ? Math.min(1, used / limit) : null,
            line,
        });
    }
    return out;
});

const open = ref(false);
const root = ref<HTMLElement>();
const btn = ref<HTMLButtonElement>();
const card = ref<HTMLElement>();
const place = ref<Record<string, string>>({});
const up = ref(false);
const EDGE = 16;

function position() {
    const b = btn.value?.getBoundingClientRect();
    const m = card.value;
    if (!b || !m) return;
    const h = m.offsetHeight;
    const w = m.offsetWidth;
    const vh = window.innerHeight;
    const vw = document.documentElement.clientWidth;
    up.value = b.bottom + 4 + h > vh - EDGE && b.top - 4 - h >= EDGE;
    const top = up.value ? b.top - 4 - h : Math.min(b.bottom + 4, Math.max(EDGE, vh - EDGE - h));
    const left = Math.min(Math.max(EDGE, b.right - w), vw - EDGE - w);
    place.value = { top: `${top}px`, left: `${left}px`, maxHeight: `${vh - 2 * EDGE}px` };
}
function onScroll(e: Event) {
    if (card.value && e.target instanceof Node && card.value.contains(e.target)) return;
    hide();
}
function outside(e: Event) {
    if (!root.value?.contains(e.target as Node)) hide();
}
function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hide();
        btn.value?.focus();
    }
}
// The space read again at each opening (the last answer shows meanwhile): the card is where
// someone looks to see how much is left
let watching: ResizeObserver | null = null;
async function show() {
    open.value = true;
    if (props.storage) void loadStorage();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    await nextTick();
    const c = card.value as (HTMLElement & { showPopover?: () => void }) | undefined;
    if (c?.showPopover && !c.matches(':popover-open')) c.showPopover();
    position();
    // The storage list arriving makes the card taller: it stays inside the screen
    watching = new ResizeObserver(position);
    if (c) watching.observe(c);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', hide);
    c?.querySelector<HTMLElement>('a, button')?.focus();
}
function hide() {
    open.value = false;
    watching?.disconnect();
    watching = null;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', hide);
}
function toSettings() {
    hide();
    void router.push(props.settings);
}
onBeforeUnmount(hide);
defineExpose({ show, hide });
</script>

<template>
    <div v-if="user" ref="root" class="account-menu">
        <button
            ref="btn"
            v-tip="kt('accountOf', name)"
            type="button"
            class="account st"
            :aria-label="kt('accountOf', name)"
            aria-haspopup="dialog"
            :aria-expanded="open"
            @click="open ? hide() : show()"
        >
            <img
                v-if="picture"
                class="av"
                :src="picture"
                alt=""
                referrerpolicy="no-referrer"
                @error="broken = picture"
            />
            <span v-else class="av ph" aria-hidden="true">{{ initial }}</span>
        </button>
        <Transition name="acct">
            <div
                v-if="open"
                ref="card"
                popover="manual"
                class="acct-card"
                :class="{ up }"
                :style="place"
                role="dialog"
                :aria-label="kt('accountOf', name)"
            >
                <div class="who">
                    <img v-if="picture" class="av big" :src="picture" alt="" referrerpolicy="no-referrer" />
                    <span v-else class="av ph big" aria-hidden="true">{{ initial }}</span>
                    <div class="name">
                        <div class="ellipsis strong">{{ user.name }}</div>
                        <div class="muted small ellipsis">{{ user.email }}</div>
                    </div>
                </div>

                <!-- Only what is connected: with nothing connected (or the connections unavailable)
                     the section folds away -->
                <M3Grow>
                    <section
                        v-if="props.storage && (status === null ? !storageError : places.length > 0)"
                        class="places"
                        :aria-label="kt('accountStorage')"
                    >
                        <div class="sec-label">{{ kt('accountStorage') }}</div>
                        <LoadSwap :ready="status !== null">
                            <template #skeleton><SkeletonBlock kind="rows" :count="2" class="sk" /></template>
                            <div v-for="p in places" :key="p.id" class="place">
                                <Icon :name="p.icon" :size="20" class="pi" />
                                <div class="pbody">
                                    <div class="pname">
                                        <span class="ellipsis">{{ p.name }}</span>
                                        <span
                                            v-if="p.favorite"
                                            v-tip="kt('accountFavorite')"
                                            class="fav"
                                            role="img"
                                            :aria-label="kt('accountFavorite')"
                                            tabindex="0"
                                        >
                                            <Icon name="star" :size="16" filled />
                                        </span>
                                    </div>
                                    <p v-if="p.error" class="small err">{{ p.error }}</p>
                                    <template v-else>
                                        <ProgressBar
                                            v-if="p.share !== null"
                                            :value="p.share"
                                            :label="kt('accountSpaceOf', p.name)"
                                            class="bar"
                                            :class="{ full: p.share >= 0.9 }"
                                        />
                                        <p v-if="p.line" class="muted small">{{ p.line }}</p>
                                    </template>
                                </div>
                            </div>
                        </LoadSwap>
                    </section>
                </M3Grow>

                <div class="acts">
                    <a
                        v-if="session.ssoAccount"
                        class="item st"
                        :href="session.ssoAccount"
                        target="_blank"
                        rel="noopener"
                        @click="hide"
                    >
                        <Icon name="external" :size="20" /> <span class="ellipsis">{{ kt('accountSso') }}</span>
                    </a>
                    <button type="button" class="item st" @click="toSettings">
                        <Icon name="settings" :size="20" /> <span class="ellipsis">{{ kt('settingsTitle') }}</span>
                    </button>
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.account-menu {
    position: relative;
    flex: none;
}
/* A 48 px target around a 32 px picture, like the bar's icon buttons */
.account {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    cursor: pointer;
}
.av {
    width: 32px;
    height: 32px;
    box-sizing: border-box;
    border: 1px solid var(--outline-v);
    border-radius: 50%;
    object-fit: cover;
}
/* In the bar: a ring around the picture (a 1 px gap, then 4 px of the primary colour), the way Google
   marks the account; 38 + 2 × 5 = 48 px, the whole ring inside the target. An outline: it takes no
   room, so nothing around the button moves */
.account .av {
    width: 38px;
    height: 38px;
    border: none;
    outline: 4px solid var(--primary);
    outline-offset: 1px;
}
.av.ph {
    display: grid;
    place-items: center;
    background: var(--pc);
    color: var(--on-pc);
    font-weight: 600;
}
.av.big {
    flex: none;
    width: 48px;
    height: 48px;
    font-size: 20px;
}
.acct-card {
    /* In the top layer (popover): the popover's own centring, frame and colours undone */
    position: fixed;
    inset: auto;
    margin: 0;
    border: none;
    color: inherit;
    z-index: 30;
    width: 320px;
    max-width: calc(100vw - 32px);
    box-sizing: border-box;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 20px 0 8px;
    border-radius: 28px;
    background: var(--sc);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
}
.who {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
    padding: 0 22px 8px;
}
.name {
    min-width: 0;
}
.strong {
    font-weight: 500;
}
.places {
    display: flex;
    flex-direction: column;
    padding: 12px 0 4px;
    border-top: 1px solid var(--outline-v);
}
.sec-label {
    padding: 0 22px 8px;
}
.sk {
    padding: 0 8px;
}
.place {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 8px 22px;
}
.pi {
    flex: none;
    color: var(--on-sv);
}
.pbody {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.pbody p {
    margin: 0;
}
.pname {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-weight: 500;
}
.fav {
    display: inline-flex;
    color: var(--primary);
}
.err {
    color: var(--error);
}
/* Nearly full: the bar takes the error's colour, the way Google warns */
.bar.full {
    --progress-track: var(--ec);
}
.bar.full :deep(.ind) {
    background: var(--error);
}
.acts {
    display: flex;
    flex-direction: column;
    padding-top: 8px;
    border-top: 1px solid var(--outline-v);
}
.item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 48px;
    padding: 0 22px;
    border: none;
    background: none;
    color: var(--on-surface);
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
}
.item .ms {
    color: var(--on-sv);
}
.acct-enter-active,
.acct-leave-active {
    transition:
        opacity 0.15s var(--ease),
        scale 0.2s var(--ease-decel);
    transform-origin: top right;
}
.acct-card.up {
    transform-origin: bottom right;
}
.acct-enter-from,
.acct-leave-to {
    opacity: 0;
    scale: 0.92;
}
@media (prefers-reduced-motion: reduce) {
    .acct-enter-active,
    .acct-leave-active {
        transition: opacity 0.15s linear;
    }
    .acct-enter-from,
    .acct-leave-to {
        scale: 1;
    }
}
</style>
