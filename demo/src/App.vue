<script setup lang="ts">
// The demo's shell: the kit's AppShell with two sections, its snackbar and confirmation dialog.
import AppShell, { type NavItem } from '@beedywool/kit/components/AppShell.vue';
import AppSnackbar from '@beedywool/kit/components/AppSnackbar.vue';
import ConfirmDialog from '@beedywool/kit/components/ConfirmDialog.vue';
import AppLockScreen from '@beedywool/kit/components/AppLockScreen.vue';
import { appLocked } from '@beedywool/kit/lib/applock';
import { pageLeft } from '@beedywool/kit/lib/pageLeave';
import { useRoute } from 'vue-router';

const route = useRoute();
const NAV: NavItem[] = [
    { to: '/components', label: 'Components', icon: 'gallery' },
    { to: '/media', label: 'Media', icon: 'video' },
];
</script>

<template>
    <AppLockScreen v-if="appLocked" />
    <AppShell v-else :nav="NAV">
        <RouterView v-slot="{ Component }">
            <Transition name="page" mode="out-in" @after-leave="pageLeft">
                <component :is="Component" :key="route.path" />
            </Transition>
        </RouterView>
    </AppShell>
    <ConfirmDialog />
    <AppSnackbar />
</template>
