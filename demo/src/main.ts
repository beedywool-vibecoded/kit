import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { kit } from '@beedywool/kit';
import '@beedywool/kit/styles.css';
import './styles.css';
import App from './App.vue';
import { ICONS } from './icons';
import { pageKey } from '@beedywool/kit/lib/settingsTabs';
import './demoTokens';

const router = createRouter({
    history: createWebHistory(),
    routes: [
        { path: '/', redirect: '/components' },
        {
            path: '/components',
            component: () => import('./views/ComponentsView.vue'),
            meta: { title: 'Components' },
        },
        { path: '/media', component: () => import('./views/MediaView.vue'), meta: { title: 'Media' } },
        // One page for every tab (/settings/account…): meta.tabs keeps it while the tab changes
        {
            path: '/settings/:tab?',
            component: () => import('./views/SettingsView.vue'),
            meta: { title: 'Settings', tabs: true },
        },
        { path: '/:rest(.*)*', redirect: '/components' },
    ],
    // A tab of the same page keeps the scroll (TabPanels glides it); a new page starts at the top
    scrollBehavior: (to, from, saved) => (pageKey(to) === pageKey(from) ? undefined : (saved ?? { top: 0 })),
});

createApp(App)
    .use(router)
    .use(kit, {
        app: { name: 'Kit demo', brand: 'KIT DEMO', id: 'kitdemo' },
        mark: { glyph: 'widgets' },
        icons: ICONS,
        router,
        lock: true,
        settings: { push: '/push', tokens: true },
    })
    .mount('#app');
