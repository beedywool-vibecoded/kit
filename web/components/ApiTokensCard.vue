<script setup lang="ts">
// Settings → Account → API tokens (optional: `settings.tokens` at install, the server's `tokens`
// option in createServer). Each token is a linked row: its name, what it may do, when it was last
// used, and Revoke. "New token" asks a name and what it may do (the scopes the server declares);
// the token is then shown once, with Copy: the server keeps only its hash.
import { computed, onMounted, ref, watch } from 'vue';
import Icon from './Icon.vue';
import M3Dialog from './M3Dialog.vue';
import SwitchRow from './SwitchRow.vue';
import ShapeLoader from './ShapeLoader.vue';
import { api, del, post } from '../lib/api';
import { confirmDelete } from '../lib/confirm';
import { ago } from '../lib/format';
import { kt } from '../lib/kitText';
import { toast, toastError } from '../lib/ui';

interface Scope {
    id: string;
    label: string;
    hint?: string;
}
interface Token {
    id: string;
    name: string;
    scopes: string[];
    hint: string;
    created: number;
    lastUsed: number | null;
}

const props = withDefaults(defineProps<{ base?: string }>(), { base: '/tokens' });

const scopes = ref<Scope[]>([]);
const tokens = ref<Token[]>([]);
const loaded = ref(false);

async function load() {
    try {
        const r = await api<{ scopes: Scope[]; tokens: Token[] }>(props.base);
        scopes.value = r.scopes;
        tokens.value = r.tokens;
    } catch (e) {
        toastError(e);
    } finally {
        loaded.value = true;
    }
}
onMounted(load);

const scopeLabel = (id: string) => scopes.value.find((s) => s.id === id)?.label ?? id;
const line = (t: Token) =>
    `${t.scopes.map(scopeLabel).join(', ')} · ${t.lastUsed ? kt('tokensLastUsed', ago(t.lastUsed)) : kt('tokensNeverUsed')}`;

async function revoke(t: Token) {
    if (!(await confirmDelete(kt('tokensRevokeWhat', t.name), kt('tokensRevokeBody'), kt('tokensRevoke')))) return;
    try {
        await del(`${props.base}/${t.id}`);
        tokens.value = tokens.value.filter((x) => x.id !== t.id);
        toast(kt('tokensRevoked'));
    } catch (e) {
        toastError(e);
    }
}

// --- New token
const open = ref(false);
const name = ref('');
const chosen = ref<Record<string, boolean>>({});
const busy = ref(false);
const made = ref('');
const canCreate = computed(() => name.value.trim().length > 0 && Object.values(chosen.value).some(Boolean));

function start() {
    name.value = '';
    chosen.value = Object.fromEntries(scopes.value.map((s) => [s.id, scopes.value.length === 1]));
    made.value = '';
    open.value = true;
}
// Closed: the token leaves the page too
watch(open, (o) => {
    if (!o) made.value = '';
});

async function create() {
    if (busy.value || !canCreate.value) return;
    busy.value = true;
    try {
        const r = await post<{ token: string; item: Token }>(props.base, {
            name: name.value.trim(),
            scopes: Object.keys(chosen.value).filter((k) => chosen.value[k]),
        });
        tokens.value = [r.item, ...tokens.value];
        made.value = r.token;
    } catch (e) {
        toastError(e);
    } finally {
        busy.value = false;
    }
}

const field = ref<HTMLInputElement>();
async function copy() {
    try {
        await navigator.clipboard.writeText(made.value);
        toast(kt('tokensCopied'));
    } catch {
        // No clipboard here (an insecure page): select it for a long press
        field.value?.select();
    }
}
</script>

<template>
    <section class="card">
        <div class="card-head">
            <Icon name="key" />
            <h2>{{ kt('tokensTitle') }}</h2>
        </div>
        <div class="body">
            <p class="muted small about">{{ kt('tokensAbout') }}</p>
            <TransitionGroup v-if="tokens.length" tag="div" name="list" class="linked">
                <div v-for="t in tokens" :key="t.id" class="tok">
                    <Icon name="key" :size="20" />
                    <div class="grow">
                        <div class="ellipsis">{{ t.name }}</div>
                        <div class="muted small">{{ line(t) }}</div>
                    </div>
                    <button
                        v-tip="kt('tokensRevoke')"
                        type="button"
                        class="icon-btn st"
                        :aria-label="`${kt('tokensRevoke')} ${t.name}`"
                        @click="revoke(t)"
                    >
                        <Icon name="remove" :size="20" />
                    </button>
                </div>
            </TransitionGroup>
            <p v-else-if="loaded" class="muted small none">{{ kt('tokensNone') }}</p>
            <div class="acts">
                <button type="button" class="btn btn-tonal st" :disabled="!loaded || !scopes.length" @click="start">
                    <Icon name="plus" :size="18" /> {{ kt('tokensNew') }}
                </button>
            </div>
        </div>

        <M3Dialog v-model="open" :title="kt('tokensNew')">
            <form v-if="!made" class="form" @submit.prevent="create">
                <label class="tf">
                    <span class="lbl">{{ kt('tokensName') }}</span>
                    <input
                        v-model="name"
                        type="text"
                        maxlength="60"
                        autocomplete="off"
                        :placeholder="kt('tokensNameHint') as string"
                    />
                </label>
                <div class="sec-label"><Icon name="check" :size="18" /> {{ kt('tokensMay') }}</div>
                <div class="linked">
                    <SwitchRow
                        v-for="s in scopes"
                        :key="s.id"
                        v-model="chosen[s.id]!"
                        :label="s.label"
                        :hint="s.hint"
                    />
                </div>
                <button type="submit" hidden />
            </form>
            <div v-else class="form">
                <p class="small once">{{ kt('tokensShownOnce') }}</p>
                <label class="tf">
                    <span class="lbl">{{ name }}</span>
                    <input ref="field" :value="made" type="text" readonly class="mono" @focus="field?.select()" />
                </label>
            </div>
            <template #actions>
                <span class="spacer" />
                <template v-if="!made">
                    <button type="button" class="btn btn-text st" @click="open = false">{{ kt('cancel') }}</button>
                    <button type="button" class="btn btn-filled st" :disabled="busy || !canCreate" @click="create">
                        <ShapeLoader v-if="busy" small :label="kt('tokensCreate')" />
                        <Icon v-else name="plus" :size="18" />
                        {{ kt('tokensCreate') }}
                    </button>
                </template>
                <template v-else>
                    <button type="button" class="btn btn-text st" @click="open = false">{{ kt('tokensDone') }}</button>
                    <button type="button" class="btn btn-filled st" @click="copy">
                        <Icon name="copy" :size="18" /> {{ kt('tokensCopy') }}
                    </button>
                </template>
            </template>
        </M3Dialog>
    </section>
</template>

<style scoped>
.body,
.form {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.form {
    gap: 16px;
}
.about,
.none,
.once {
    margin: 0;
}
.tok {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 64px;
    padding: 8px 6px 8px 14px;
    background: var(--sch);
    color: var(--on-sv);
}
.grow {
    flex: 1;
    min-width: 0;
}
.grow > :first-child {
    color: var(--on-surface);
}
.acts {
    display: flex;
    gap: 8px;
}
.mono {
    font-family: ui-monospace, monospace;
    font-size: 13px;
}
</style>
