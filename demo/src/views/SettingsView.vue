<script setup lang="ts">
// The kit's settings page with every tab: General (with a demo card choosing who is looking), the
// app's own tabs (Storage as a component, Library as a slot), Account and Admin. The demo has no
// server: "View as" sets the session the page reads (no sign-in, a member, an admin).
import { computed, ref, watch } from 'vue';
import Icon from '@beedywool/kit/components/Icon.vue';
import SettingsPage from '@beedywool/kit/components/SettingsPage.vue';
import SwitchRow from '@beedywool/kit/components/SwitchRow.vue';
import { session } from '@beedywool/kit/lib/api';
import type { SettingsTab } from '@beedywool/kit';
import DemoStorageTab from '../components/DemoStorageTab.vue';

type Viewer = 'none' | 'member' | 'admin';
const VIEWERS: { id: Viewer; label: string }[] = [
    { id: 'none', label: 'No sign-in' },
    { id: 'member', label: 'Member' },
    { id: 'admin', label: 'Admin' },
];
const viewer = ref<Viewer>((sessionStorage.getItem('kitdemo.viewer') as Viewer | null) ?? 'admin');
watch(
    viewer,
    (v) => {
        sessionStorage.setItem('kitdemo.viewer', v);
        session.noAuth = false;
        session.user =
            v === 'none'
                ? null
                : { sub: '1', email: 'ada@example.com', name: 'Ada Lovelace', picture: '', admin: v === 'admin' };
    },
    { immediate: true }
);
const auth = computed(() => viewer.value !== 'none');

const TABS: SettingsTab[] = [
    { id: 'storage', label: 'Storage', icon: 'storage', component: DemoStorageTab },
    { id: 'library', label: 'Media library', short: 'Library', icon: 'video', badge: 2 },
];
const autoplay = ref(true);
const sharing = ref(false);
const hdr = ref(true);
const mentions = ref(true);
</script>

<template>
    <SettingsPage :tabs="TABS" :auth="auth" media remember :badges="{ account: 1 }">
        <template #general>
            <section class="card">
                <div class="card-head">
                    <Icon name="widgets" />
                    <h2>Demo</h2>
                </div>
                <div class="setting">
                    <div class="grow">
                        <div>View as</div>
                        <div class="muted small">Which tabs a person sees</div>
                    </div>
                    <div class="segmented" role="radiogroup" aria-label="View as">
                        <button
                            v-for="v in VIEWERS"
                            :key="v.id"
                            type="button"
                            role="radio"
                            class="st"
                            :class="{ on: viewer === v.id }"
                            :aria-checked="viewer === v.id"
                            @click="viewer = v.id"
                        >
                            {{ v.label }}
                        </button>
                    </div>
                </div>
            </section>
        </template>
        <!-- Rows of the app's own at the end of Appearance, and under the notification switches -->
        <template #appearance>
            <div class="linked slot-rows">
                <SwitchRow v-model="hdr" icon="sun" label="HDR" hint="Brighter highlights where photos have them." />
            </div>
        </template>
        <template #push>
            <div class="linked slot-rows">
                <SwitchRow v-model="mentions" icon="bell" label="Mentions" hint="When someone names you." />
            </div>
        </template>
        <template #tab-library>
            <section class="card lib">
                <div class="card-head">
                    <Icon name="video" />
                    <h2>Library</h2>
                </div>
                <SwitchRow v-model="autoplay" label="Play videos on their own" />
                <SwitchRow v-model="sharing" label="Share new albums" hint="Two albums wait for a choice." />
            </section>
        </template>
        <template #admin>
            <section class="card">
                <div class="card-head">
                    <Icon name="tune" />
                    <h2>Library limits</h2>
                </div>
                <SwitchRow v-model="sharing" label="Members may share albums" />
            </section>
        </template>
    </SettingsPage>
</template>

<style scoped>
.setting {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px 16px;
    padding: 4px 0 0;
}
.setting > .grow {
    flex: 1 1 200px;
}
.slot-rows {
    margin-top: 12px;
}
.lib {
    max-width: calc(50% - 8px);
    display: flex;
    flex-direction: column;
    gap: 8px;
}
@media (max-width: 900px) {
    .lib {
        max-width: none;
    }
}
</style>
