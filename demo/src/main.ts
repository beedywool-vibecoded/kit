import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { kit } from '@beedywool/kit';
import '@beedywool/kit/styles.css';
import './styles.css';
import App from './App.vue';
import { ICONS } from './icons';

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
        { path: '/:rest(.*)*', redirect: '/components' },
    ],
});

createApp(App)
    .use(router)
    .use(kit, {
        app: { name: 'Kit demo', brand: 'KIT DEMO', id: 'kitdemo' },
        mark: { glyph: 'widgets' },
        icons: ICONS,
        router,
        lock: true,
    })
    .mount('#app');
