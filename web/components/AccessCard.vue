<script setup lang="ts">
// Access (admins): who can sign in, by BlackLight account e-mail, and the accounts that did.
// Talks to the template server's /admin/allowlist and /admin/users.
// Every word is in `texts`: an app says what access means for it (Lock: "Keyholder only", what a
// removal does) or passes its translations (Forge), without a copy of this file.
import { computed, onMounted, reactive, ref } from 'vue';
import CollapsibleCard from './CollapsibleCard.vue';
import { foldHooks as fold } from '../lib/collapse';
import Icon, { type IconName } from './Icon.vue';
import { confirmDelete } from '../lib/confirm';
import { api, del, post } from '../lib/api';
import { ago } from '../lib/format';
import { toast, toastError } from '../lib/ui';
import type { AccountRow, AllowEntry } from '../lib/types';

// Pictures that didn't load (an address gone stale): the initial instead of a broken image
const broken = reactive(new Set<string>());

export interface AccessTexts {
    title: string;
    intro: string;
    summary: (n: number) => string;
    placeholder: string;
    email: string;
    note: string;
    noteLabel: string;
    allow: string;
    allowed: (who: string) => string;
    removeWhat: (who: string) => string;
    removeText: string;
    remove: string;
    removed: (who: string) => string;
    removeAccess: string;
    removeWho: (who: string) => string;
    allowedList: string;
    admin: string;
    fromEnv: string;
    added: (when: string) => string;
    nobody: string;
    accounts: string;
    lastSeen: (when: string) => string;
    allowedChip: string;
    noAccess: string;
    noUsers: string;
}
const EN: AccessTexts = {
    title: 'Access',
    intro: 'Who can sign in: their verified BlackLight e-mail.',
    summary: (n) => `${n} ${n === 1 ? 'address' : 'addresses'}`,
    placeholder: 'friend@example.com',
    email: 'BlackLight account e-mail',
    note: 'Note (optional)',
    noteLabel: 'Note',
    allow: 'Allow',
    allowed: (who) => `${who} can now sign in.`,
    removeWhat: (who) => `access for ${who}`,
    removeText: 'Their open sessions stop working right away.',
    remove: 'Remove',
    removed: (who) => `${who} removed.`,
    removeAccess: 'Remove access',
    removeWho: (who) => `Remove ${who}`,
    allowedList: 'Allowed',
    admin: 'Admin',
    fromEnv: 'from ADMINS',
    added: (when) => `added ${when}`,
    nobody: 'Nobody yet besides the admins.',
    accounts: 'Accounts that signed in',
    lastSeen: (when) => `last seen ${when}`,
    allowedChip: 'Allowed',
    noAccess: 'No access',
    noUsers: 'No BlackLight account has signed in yet.',
};
const props = defineProps<{ texts?: Partial<AccessTexts>; icon?: IconName }>();
const tx = computed<AccessTexts>(() => ({ ...EN, ...props.texts }));

const allowlist = ref<AllowEntry[]>([]);
const users = ref<AccountRow[]>([]);
const envAdmins = ref<string[]>([]);
const entry = ref('');
const note = ref('');

async function load() {
    try {
        const [a, u] = await Promise.all([
            api<{ allowlist: AllowEntry[] }>('/admin/allowlist'),
            api<{ users: AccountRow[]; envAdmins: string[] }>('/admin/users'),
        ]);
        allowlist.value = a.allowlist;
        users.value = u.users;
        envAdmins.value = u.envAdmins;
    } catch (e) {
        toastError(e);
    }
}
onMounted(load);

async function add(value = entry.value) {
    if (!value.trim()) return;
    try {
        allowlist.value = (
            await post<{ allowlist: AllowEntry[] }>('/admin/allowlist', { entry: value.trim(), note: note.value })
        ).allowlist;
        entry.value = '';
        note.value = '';
        toast(tx.value.allowed(value.trim()));
        await load();
    } catch (e) {
        toastError(e);
    }
}
async function remove(e: string) {
    if (!(await confirmDelete(tx.value.removeWhat(e), tx.value.removeText, tx.value.remove))) return;
    try {
        allowlist.value = (
            await del<{ allowlist: AllowEntry[] }>(`/admin/allowlist/${encodeURIComponent(e)}`)
        ).allowlist;
        toast(tx.value.removed(e));
        await load();
    } catch (err) {
        toastError(err);
    }
}
// Folded: how many addresses may sign in
const summary = computed(() => tx.value.summary(allowlist.value.length));
</script>

<template>
    <CollapsibleCard id="access" :icon="icon ?? 'shield'" :title="tx.title" :summary="summary" class="access">
        <p class="muted small intro">{{ tx.intro }}</p>
        <form class="add" @submit.prevent="add()">
            <label class="field grow"
                ><Icon name="person" :size="20" /><input
                    v-model="entry"
                    type="email"
                    :placeholder="tx.placeholder"
                    :aria-label="tx.email"
            /></label>
            <label class="field note"
                ><input v-model="note" :placeholder="tx.note" :aria-label="tx.noteLabel" maxlength="200"
            /></label>
            <button class="btn btn-filled st" type="submit" :disabled="!entry.trim()">
                <Icon name="plus" :size="18" /> {{ tx.allow }}
            </button>
        </form>

        <h3>{{ tx.allowedList }}</h3>
        <div v-for="a in envAdmins" :key="`env-${a}`" class="row-a">
            <Icon name="key" :size="18" />
            <span class="grow ellipsis">{{ a }}</span>
            <span class="chip">{{ tx.admin }}</span>
            <span class="muted small src">{{ tx.fromEnv }}</span>
        </div>
        <TransitionGroup :css="false" @enter="fold.onEnter" @leave="fold.onLeave">
            <div v-for="a in allowlist" :key="a.entry" class="row-a">
                <Icon name="person" :size="18" />
                <span class="grow">
                    <span class="ellipsis">{{ a.entry }}</span>
                    <span class="muted small">{{ a.note ? `${a.note} · ` : '' }}{{ tx.added(ago(a.added)) }}</span>
                </span>
                <button
                    v-tip="tx.removeAccess"
                    type="button"
                    class="icon-btn st"
                    :aria-label="tx.removeWho(a.entry)"
                    @click="remove(a.entry)"
                >
                    <Icon name="remove" :size="18" />
                </button>
            </div>
        </TransitionGroup>
        <p v-if="!allowlist.length && !envAdmins.length" class="muted small">{{ tx.nobody }}</p>

        <h3>{{ tx.accounts }}</h3>
        <div v-for="u in users" :key="u.sub" class="row-a">
            <img
                v-if="u.picture && !broken.has(u.picture)"
                :src="u.picture"
                class="av"
                alt=""
                referrerpolicy="no-referrer"
                @error="broken.add(u.picture)"
            />
            <span v-else class="av ph">{{ (u.name || u.email || '?').slice(0, 1).toUpperCase() }}</span>
            <span class="grow">
                <span class="ellipsis">{{ u.name || u.email }}</span>
                <span class="muted small ellipsis"
                    >{{ u.email ? `${u.email} · ` : '' }}{{ tx.lastSeen(ago(u.lastLogin)) }}</span
                >
            </span>
            <span v-if="u.admin" class="chip">{{ tx.admin }}</span>
            <span v-else-if="u.allowed" class="chip chip-outline">{{ tx.allowedChip }}</span>
            <template v-else>
                <span class="chip chip-outline muted no-access">{{ tx.noAccess }}</span>
                <button type="button" class="btn btn-text st" @click="add(u.email)">{{ tx.allow }}</button>
            </template>
        </div>
        <p v-if="!users.length" class="muted small">{{ tx.noUsers }}</p>
    </CollapsibleCard>
</template>

<style scoped>
.intro {
    margin: 0 0 12px;
}
.add {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;
}
.add .grow {
    flex: 2 1 260px;
}
.note {
    flex: 1 1 160px;
}
h3 {
    font-size: 14px;
    font-weight: 600;
    color: var(--on-sv);
    margin: 16px 0 4px;
}
.row-a {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
    padding: 6px 0;
    border-top: 1px solid var(--sch);
}
.row-a .grow {
    flex: 1;
    min-width: 0;
}
.row-a .grow > * {
    display: block;
}
.src {
    white-space: nowrap;
}
.av {
    width: 32px;
    height: 32px;
    border-radius: 16px;
    object-fit: cover;
    flex-shrink: 0;
}
.av.ph {
    display: grid;
    place-items: center;
    background: var(--pc);
    color: var(--on-pc);
    font-weight: 600;
}
@media (max-width: 760px) {
    .src {
        display: none;
    }
}
/* A narrow phone keeps the name and address readable: "Allow" already says there's no access */
@media (max-width: 420px) {
    .no-access {
        display: none;
    }
}
</style>
