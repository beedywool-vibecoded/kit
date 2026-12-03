<script setup lang="ts">
// Settings → Connections: the Google Drive, Telegram and Nextcloud accounts this app may use, all
// optional, one of each per account. Google's consent opens in a popup (Google refuses frames, and the
// Launcher shows the app in one); Telegram is a user account signed in once (TelegramDialog); Nextcloud
// signs in on the person's own server, in a popup too (NextcloudDialog). These rows only connect them:
// what each provider is asked to do belongs to the app, which adds it through:
// - `consequence`: what disconnecting means here (the confirmation's text, per provider);
// - `askDisconnect`: replaces the confirmation (Verse's dialog asking whether to keep the files);
// - `favorite`: shows "New files go to" once two are connected (a server keeping a favorite);
// - `icons`: a provider's own icon in every state (Verse's Drive keeps its drive, filled, once
//   connected, instead of the check), or one per state, `{ on, off }` (Cadence's cloud, then its
//   cloud with a check once connected);
// - CSS variables for a denser card: `--storage-row-padding` (14px 0), `--storage-row-after`
//   (space under a connection, 0) and `--storage-text-basis` (the text's share of a row before the
//   button goes under it, 240px; an app with short button words keeps it on the line with less);
// - slots: `#intro` above the rows, `#row="{ provider, account }"` under a connected row (a sync
//   line, the space used), `#after` below them (usage tiles, restore, move songs).
import { computed, onMounted, ref } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import M3Select from './M3Select.vue';
import ShapeLoader from './ShapeLoader.vue';
import SkeletonBlock from './SkeletonBlock.vue';
import NextcloudDialog from './NextcloudDialog.vue';
import TelegramDialog from './TelegramDialog.vue';
import { confirmAction } from '../lib/confirm';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';
import {
    connectDrive,
    connected,
    disconnect,
    loadStorage,
    PROVIDER_NAME,
    PROVIDERS,
    setFavorite,
    storage,
    storageError,
    type DriveConnection,
    type NextcloudConnection,
    type Provider,
    type TelegramConnection,
} from '../lib/storage';
import { toast, toastError } from '../lib/ui';

const props = defineProps<{
    consequence?: Partial<Record<Provider, string>>;
    askDisconnect?: (provider: Provider) => void;
    favorite?: boolean;
    icons?: Partial<Record<Provider, IconName | { on: IconName; off: IconName }>>;
}>();

const app = kitApp();
const busy = ref<'' | Provider>('');
const telegramOpen = ref(false);
const nextcloudOpen = ref(false);

const ICON: Record<Provider, IconName> = { drive: 'storage', telegram: 'send', nextcloud: 'cloud' };

/** A row's icon: the app's (one, or one per state), else the kit's (Drive's check once connected). */
function iconOf(p: Provider, ok: boolean): IconName {
    const own = props.icons?.[p];
    if (own) return typeof own === 'string' ? own : ok ? own.on : own.off;
    return p === 'drive' && ok ? 'done' : ICON[p];
}

type Account = DriveConnection | TelegramConnection | NextcloudConnection;

/** The account's one line: an address, a name and a phone, a user on a server. */
function lineOf(p: Provider, a: Account): string {
    if (p === 'drive') return (a as DriveConnection).email || kt('storageConnected');
    if (p === 'telegram') {
        const t = a as TelegramConnection;
        return (
            [t.name || (t.username ? `@${t.username}` : ''), t.phone].filter(Boolean).join(' · ') ||
            kt('storageConnected')
        );
    }
    const n = a as NextcloudConnection;
    return [n.name || n.user, n.server].join(' · ');
}

const rows = computed(() => {
    const s = storage.value;
    if (!s) return [];
    return PROVIDERS.map((p) => {
        const account = s[p].account as Account | null;
        // Nextcloud needs nothing set up on the server: any server address works
        return {
            id: p,
            configured: p === 'nextcloud' || s[p].configured,
            account,
            ok: Boolean(account && !account.error),
        };
    });
});

const linked = computed(() => connected(storage.value));

onMounted(() => void loadStorage());

function connect(p: Provider) {
    if (p === 'drive') connectDrive();
    else if (p === 'telegram') telegramOpen.value = true;
    else nextcloudOpen.value = true;
}

async function remove(p: Provider) {
    if (props.askDisconnect) return props.askDisconnect(p);
    const text = props.consequence?.[p] ?? kt(p === 'telegram' ? 'storageEndsSession' : 'storageFilesStay', app.name);
    const ok = await confirmAction(kt('storageDisconnectTitle', PROVIDER_NAME[p]), text, kt('storageDisconnect'));
    if (!ok) return;
    busy.value = p;
    try {
        await disconnect(p);
        toast(kt('storageDisconnected', PROVIDER_NAME[p]));
    } catch (e) {
        toastError(e);
    } finally {
        busy.value = '';
    }
}

// Where new files go first: with two connected, both side by side; three don't fit a phone
const fav = computed({
    get: () => storage.value?.favorite ?? linked.value[0] ?? 'drive',
    set: (v: Provider) => void choose(v),
});
async function choose(v: Provider) {
    if (v === storage.value?.favorite) return;
    try {
        await setFavorite(v);
        toast(kt('storageNewFilesTo', PROVIDER_NAME[v]));
    } catch (e) {
        toastError(e);
    }
}
</script>

<template>
    <SkeletonBlock v-if="!storage && !storageError" kind="rows" :count="3" />
    <p v-else-if="!storage" class="notice" role="alert"><Icon name="alert" :size="18" /> {{ storageError }}</p>
    <template v-else>
        <slot name="intro" :linked="linked" />
        <div v-for="r in rows" :key="r.id" class="conn">
            <div class="setting">
                <Icon :name="iconOf(r.id, r.ok)" :size="22" :filled="r.ok" class="lead" :class="{ on: r.ok }" />
                <div class="grow">
                    <div>{{ PROVIDER_NAME[r.id] }}</div>
                    <div v-if="!r.configured" class="muted small">{{ kt('storageNotSetUp') }}</div>
                    <div v-else-if="!r.account" class="muted small">
                        {{ r.id === 'telegram' ? kt('storageTelegramHint') : kt('storageNotConnected') }}
                    </div>
                    <div v-else class="muted small ellipsis">{{ lineOf(r.id, r.account) }}</div>
                </div>
                <button
                    v-if="r.configured && (!r.account || r.account.error)"
                    type="button"
                    class="btn btn-filled st"
                    @click="connect(r.id)"
                >
                    <Icon :name="r.id === 'telegram' ? 'key' : 'external'" :size="18" />
                    {{ r.account ? kt('storageConnectAgain') : kt('storageConnect', PROVIDER_NAME[r.id]) }}
                </button>
                <button
                    v-else-if="r.account"
                    type="button"
                    class="btn btn-outlined st"
                    :disabled="busy === r.id"
                    @click="remove(r.id)"
                >
                    <ShapeLoader v-if="busy === r.id" small /> {{ kt('storageDisconnect') }}
                </button>
            </div>
            <p v-if="r.account?.error" class="notice" role="alert">
                <Icon name="alert" :size="18" /> {{ r.account.error }}
            </p>
            <slot v-if="r.account" name="row" :provider="r.id" :account="r.account" />
        </div>

        <div v-if="favorite && linked.length > 1" class="fav">
            <span class="sec-label"><Icon name="star" :size="18" /> {{ kt('storageNewFilesGoTo') }}</span>
            <div v-if="linked.length === 2" class="segmented" role="radiogroup" :aria-label="kt('storageNewFilesGoTo')">
                <button
                    v-for="p in linked"
                    :key="p"
                    type="button"
                    role="radio"
                    class="st"
                    :class="{ on: fav === p }"
                    :aria-checked="fav === p"
                    @click="fav = p"
                >
                    <Icon v-if="fav === p" name="check" :size="18" /> {{ PROVIDER_NAME[p] }}
                </button>
            </div>
            <M3Select
                v-else
                v-model="fav"
                :label="kt('storageNewFilesGoTo')"
                :options="linked.map((p) => ({ value: p, label: PROVIDER_NAME[p] }))"
            />
            <span class="muted small">{{ kt('storageFavoriteHint') }}</span>
        </div>

        <slot name="after" :linked="linked" />

        <TelegramDialog v-model="telegramOpen" />
        <NextcloudDialog v-model="nextcloudOpen" />
    </template>
</template>

<style scoped>
.conn {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-bottom: var(--storage-row-after, 0);
}
/* A rule between the rows, never above the first one */
.conn + .conn,
.fav {
    border-top: 1px solid var(--sch);
}
.setting {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: var(--storage-row-padding, 14px 0);
    flex-wrap: wrap;
}
.setting > .grow {
    flex: 1 1 var(--storage-text-basis, 240px);
    min-width: 0;
}
.lead {
    color: var(--on-sv);
}
.lead.on {
    color: var(--primary);
}
.fav {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 0 4px;
}
.notice {
    display: flex;
    gap: 10px;
    align-items: center;
    margin: 0 0 4px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--ec);
    color: var(--on-ec);
}
</style>
