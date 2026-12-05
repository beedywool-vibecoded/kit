<script setup lang="ts">
// The settings page every app shows, in tabs, always in this order:
//   General   Appearance, App (install, updates), the app's `general` cards (then, without Account,
//             notifications and the app lock), About (always last)
//   <app>     the app's own tabs (`tabs`: Sources, Storage, Wellbeing…), a component or a slot each
//   Account   an app with sign-in: who you are and signing out, notifications, app lock, API tokens
//             (`settings.tokens`), `account`
//   Admin     admins only (the server checks again): Access, then the app's `admin` cards
// The tab is in the address (/settings/<tab>, General at /settings), so a link opens it and the
// Launcher's /settings still lands here; the app's route is `/settings/:tab?` with `meta.tabs`
// (lib/settingsTabs.ts `pageKey` keeps the page while its tabs change). Switching a tab glides
// (TabPanels). Two columns of cards in each kit tab, one under 900 px.
// What the kit cards show comes from the install's `settings` (and `lock`); a prop of the same
// name wins. `settings.seed: false` leaves the seed color out of Appearance (the app's colors come
// from elsewhere). `settings.appCard: false` leaves out the App card (a native shell isn't installed from
// the browser). Every word is kitText's.
// Slots: `general`, `account`, `admin`, `tab-<id>` (cards); `appearance` (rows at the end of the
// Appearance card: HDR in Frames), `push` (rows under the notification switches: which kinds) and
// `about` (rows at the end of About: PoGo Utils' data credits), all empty unless the app fills them.
// Off by default: `remember` (the page's own address reopens the tab last shown on this device),
// `badges` (a count on General, Account or Admin), `only` (just these tabs, Stash while it's closed).
import { computed, ref, useSlots, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppTabs, { type AppTab } from './AppTabs.vue';
import TabPanels from './TabPanels.vue';
import Icon from './Icon.vue';
import AppearanceCard from './AppearanceCard.vue';
import AppCard from './AppCard.vue';
import AboutCard from './AboutCard.vue';
import AccountCard from './AccountCard.vue';
import AccessCard, { type AccessTexts } from './AccessCard.vue';
import PushControl from './PushControl.vue';
import AppLockSettings from './AppLockSettings.vue';
import ApiTokensCard from './ApiTokensCard.vue';
import { session } from '../lib/api';
import { kitApp, kitSettings } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import {
    ACCOUNT,
    ADMIN,
    GENERAL,
    isBasePath,
    pathForTab,
    tabFromPath,
    visibleSettingsTabs,
    type SettingsTab,
} from '../lib/settingsTabs';

const props = withDefaults(
    defineProps<{
        /** The app's own tabs, between General and Account */
        tabs?: SettingsTab[];
        /** The page's address ('/settings'); a tab is <base>/<id> */
        base?: string;
        /** The app has sign-in (Account, Admin). Default: the install's `settings.auth`, else true */
        auth?: boolean;
        /** PushControl's base ('/push'); false: no notifications. Default: the install's */
        push?: string | false;
        /** What the notifications are for (PushControl's `about`) */
        pushAbout?: string;
        /** What "Show details" adds when on (PushControl's `detailsHint`). Default: the install's */
        pushDetailsHint?: string;
        /** "Show details" before this device subscribes (PushControl's `detailsDefault`). Default: the install's */
        pushDetailsDefault?: boolean;
        /** Side by side in Appearance. Default: the install's `settings.media` */
        media?: boolean;
        /** The app lock card. Default: the install's `lock` */
        lock?: boolean;
        /** AccessCard's words, for an app that has its own (Forge, PoGo Utils) */
        accessTexts?: Partial<AccessTexts>;
        /** The page's own address reopens the tab last shown on this device (a tab's address still
         *  opens that tab) */
        remember?: boolean;
        /** A count beside a kit tab's label (something waiting there), like an app tab's `badge` */
        badges?: Partial<Record<'general' | 'account' | 'admin', number>>;
        /** Only these tabs (ids, kit's or app's); the rest are hidden while it's set */
        only?: string[];
        /** Personal API tokens in Account. Default: the install's `settings.tokens` */
        tokens?: boolean;
        /** About's version, when the build's isn't the app's (Roundbar: its Go service's) */
        version?: string;
    }>(),
    {
        tabs: () => [],
        base: '/settings',
        auth: undefined,
        push: undefined,
        pushAbout: undefined,
        pushDetailsHint: undefined,
        pushDetailsDefault: undefined,
        media: undefined,
        lock: undefined,
        accessTexts: undefined,
        remember: false,
        badges: undefined,
        only: undefined,
        version: undefined,
        tokens: undefined,
    }
);
const slots = useSlots();
const route = useRoute();
const router = useRouter();

const cfg = kitSettings();
const auth = computed(() => props.auth ?? cfg.auth ?? true);
const push = computed(() => (props.push === undefined ? cfg.push : props.push || undefined));
const pushAbout = computed(() => props.pushAbout ?? cfg.pushAbout);
const pushDetailsHint = computed(() => props.pushDetailsHint ?? cfg.pushDetailsHint);
const pushDetailsDefault = computed(() => props.pushDetailsDefault ?? cfg.pushDetailsDefault ?? false);
const media = computed(() => props.media ?? cfg.media ?? false);
const lock = computed(() => props.lock ?? cfg.lock ?? false);
const tokens = computed(() => props.tokens ?? cfg.tokens ?? false);

const visible = computed(() =>
    visibleSettingsTabs({
        appTabs: props.tabs.map((t) => t.id),
        auth: auth.value,
        user: session.user,
        only: props.only,
    })
);
// The kit's Account (an app's own 'account' tab, in an app without the kit's sign-in, isn't it)
const hasAccount = computed(() => auth.value && visible.value.includes(ACCOUNT));

const KIT_TABS: Record<string, () => AppTab> = {
    [GENERAL]: () => ({ id: GENERAL, label: kt('settingsGeneral'), icon: 'tune', badge: props.badges?.general }),
    [ACCOUNT]: () => ({ id: ACCOUNT, label: kt('settingsAccount'), icon: 'profile', badge: props.badges?.account }),
    [ADMIN]: () => ({ id: ADMIN, label: kt('settingsAdmin'), icon: 'shield', badge: props.badges?.admin }),
};
const tabList = computed<AppTab[]>(() =>
    visible.value.map((id) => {
        const own = props.tabs.find((t) => t.id === id);
        return own ? { id, label: own.label, short: own.short, icon: own.icon, badge: own.badge } : KIT_TABS[id]!();
    })
);
// `remember`: the tab last shown, reopened once when the page opens at its own address
const memoKey = () => `${kitApp().id}.settings.tab`;
function recalled(): string | null {
    try {
        return localStorage.getItem(memoKey());
    } catch {
        return null;
    }
}
const restore = ref<string | null>(
    props.remember && route.query.tab === undefined && isBasePath(route.path, props.base) ? recalled() : null
);
watch(
    () => route.path,
    (p) => {
        if (!isBasePath(p, props.base)) restore.value = null;
    }
);
const current = computed(() =>
    restore.value && visible.value.includes(restore.value) && isBasePath(route.path, props.base)
        ? restore.value
        : tabFromPath(route.path, props.base, visible.value, route.query.tab)
);
// Not while the session is on its way: the tab shown then may only be standing in for Account or Admin
watch(
    current,
    (id) => {
        if (!props.remember || (auth.value && !session.user)) return;
        try {
            localStorage.setItem(memoKey(), id);
        } catch {
            // remembered for this visit only
        }
    },
    { immediate: true }
);
const appTab = computed(() => props.tabs.find((t) => t.id === current.value));

function open(id: string) {
    restore.value = null;
    if (id !== current.value) void router.replace(pathForTab(id, props.base));
}

// The address always names the tab shown: an old ?tab= link, a tab this person can't open (Admin for
// a member), /settings/general. Not while the session is still on its way (Admin would look hidden).
watch(
    [current, () => route.fullPath],
    () => {
        if (auth.value && !session.user) return;
        // The page is leaving (another section was opened): its old tab must not pull it back
        const b = props.base.replace(/\/+$/, '');
        if (route.path !== b && !route.path.startsWith(`${b}/`)) return;
        const want = pathForTab(current.value, props.base);
        if (route.path !== want || route.query.tab !== undefined) {
            const query = { ...route.query };
            delete query.tab;
            void router.replace({ path: want, query, hash: route.hash });
        }
    },
    { immediate: true }
);

// Push and the app lock live in Account; an app without sign-in shows them under General
const accountSecond = computed(() => lock.value || tokens.value || Boolean(slots.account));
</script>

<template>
    <div class="page settings-page">
        <div class="page-title">
            <h1>{{ kt('settingsTitle') }}</h1>
        </div>
        <AppTabs
            compact
            :model-value="current"
            :tabs="tabList"
            :label="kt('settingsTitle')"
            @update:model-value="open"
        />
        <TabPanels :panel="current">
            <div v-if="current === GENERAL" class="cols">
                <div class="col">
                    <AppearanceCard :media="media" :seed-row="cfg.seed !== false"
                        ><slot name="appearance"
                    /></AppearanceCard>
                    <AppCard v-if="cfg.appCard !== false" />
                </div>
                <div class="col">
                    <!-- Without Account: the app's general cards, then its notifications and app lock -->
                    <slot v-if="!hasAccount" name="general" />
                    <template v-if="!hasAccount">
                        <section v-if="push" class="card">
                            <div class="card-head">
                                <Icon name="bell" />
                                <h2>{{ kt('pushTitle') }}</h2>
                            </div>
                            <PushControl
                                :base="push"
                                :about="pushAbout"
                                :details-hint="pushDetailsHint"
                                :details-default="pushDetailsDefault"
                            />
                            <slot name="push" />
                        </section>
                        <section v-if="lock" class="card">
                            <div class="card-head">
                                <Icon name="pin" />
                                <h2>{{ kt('appLock') }}</h2>
                            </div>
                            <AppLockSettings />
                        </section>
                    </template>
                    <slot v-if="hasAccount" name="general" />
                    <AboutCard :version="version"><slot name="about" /></AboutCard>
                </div>
            </div>

            <div v-else-if="current === ACCOUNT && hasAccount" class="cols" :class="{ one: !accountSecond }">
                <div class="col">
                    <AccountCard />
                    <section v-if="push" class="card">
                        <div class="card-head">
                            <Icon name="bell" />
                            <h2>{{ kt('pushTitle') }}</h2>
                        </div>
                        <PushControl
                            :base="push"
                            :about="pushAbout"
                            :details-hint="pushDetailsHint"
                            :details-default="pushDetailsDefault"
                        />
                        <slot name="push" />
                    </section>
                </div>
                <div v-if="accountSecond" class="col">
                    <section v-if="lock" class="card">
                        <div class="card-head">
                            <Icon name="pin" />
                            <h2>{{ kt('appLock') }}</h2>
                        </div>
                        <AppLockSettings />
                    </section>
                    <ApiTokensCard v-if="tokens" />
                    <slot name="account" />
                </div>
            </div>

            <div v-else-if="current === ADMIN" class="cols" :class="{ one: !slots.admin }">
                <div class="col">
                    <AccessCard :texts="accessTexts" />
                </div>
                <div v-if="slots.admin" class="col">
                    <slot name="admin" />
                </div>
            </div>

            <div v-else-if="appTab" class="app-tab">
                <component :is="appTab.component" v-if="appTab.component" />
                <slot v-else :name="`tab-${appTab.id}`" />
            </div>
        </TabPanels>
    </div>
</template>

<style scoped>
.cols {
    display: flex;
    gap: 16px;
    align-items: flex-start;
}
.col {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
}
/* One column of cards: as wide as a column of two, never a card stretched across the page */
.cols.one > .col {
    flex: 0 1 calc(50% - 8px);
}
@media (max-width: 900px) {
    .cols {
        flex-direction: column;
        align-items: stretch;
    }
    .cols.one > .col {
        flex: 1 1 auto;
    }
}
</style>
