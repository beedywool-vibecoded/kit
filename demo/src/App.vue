<script setup lang="ts">
// The demo's shell: the kit's AppShell with three sections, its snackbar and confirmation dialog.
import AppShell, { type NavItem } from '@beedywool/kit/components/AppShell.vue';
import AppSnackbar from '@beedywool/kit/components/AppSnackbar.vue';
import ConfirmDialog from '@beedywool/kit/components/ConfirmDialog.vue';
import AppLockScreen from '@beedywool/kit/components/AppLockScreen.vue';
import { appLocked } from '@beedywool/kit/lib/applock';
import { pageLeft } from '@beedywool/kit/lib/pageLeave';
import { pageKey } from '@beedywool/kit/lib/settingsTabs';
import { useRoute } from 'vue-router';
import { edge } from './edge';

const route = useRoute();
const NAV: NavItem[] = [
    { to: '/components', label: 'Components', icon: 'gallery' },
    { to: '/media', label: 'Media', icon: 'video' },
    { to: '/settings', label: 'Settings', icon: 'settings' },
];
</script>

<template>
    <AppLockScreen v-if="appLocked" />
    <AppShell v-else :nav="NAV" :floating-bar="edge">
        <RouterView v-slot="{ Component }">
            <Transition name="page" mode="out-in" @after-leave="pageLeft">
                <component :is="Component" :key="pageKey(route)" />
            </Transition>
        </RouterView>
    </AppShell>
    <ConfirmDialog />
    <AppSnackbar />
</template>
