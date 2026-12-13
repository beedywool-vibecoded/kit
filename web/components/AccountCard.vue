<script setup lang="ts">
// Settings → Account: who is signed in (picture or initial, name, e-mail), the BlackLight account
// page when the server signs in through it, and signing out (none with AUTH=none).
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import { session, signOut } from '../lib/api';
import { confirmAction } from '../lib/confirm';
import { kitApp } from '../lib/kitConfig';
import { kt } from '../lib/kitText';

const app = kitApp();
// A picture that doesn't load (an address gone stale): the initial instead of a broken image
const broken = ref('');
const initial = computed(() => (session.user?.name || session.user?.email || '?').slice(0, 1).toUpperCase());

async function leave() {
    if (await confirmAction(kt('signOutAsk'), kt('signOutBody', app.name), kt('signOut'))) await signOut();
}
</script>

<template>
    <section class="card">
        <div class="card-head">
            <Icon name="profile" />
            <h2>{{ kt('settingsAccount') }}</h2>
        </div>
        <div class="setting">
            <div class="grow ident">
                <img
                    v-if="session.user?.picture && broken !== session.user.picture"
                    :src="session.user.picture"
                    class="av"
                    alt=""
                    referrerpolicy="no-referrer"
                    @error="broken = session.user?.picture ?? ''"
                />
                <span v-else class="av ph" aria-hidden="true">{{ initial }}</span>
                <div class="name">
                    <div class="ellipsis">{{ session.user?.name || kt('accountSignedIn') }}</div>
                    <div class="muted small wrap">
                        {{ session.noAuth ? kt('accountNoSignIn') : session.user?.email }}
                    </div>
                </div>
            </div>
            <div class="acts">
                <a
                    v-if="session.ssoAccount"
                    class="btn btn-tonal st"
                    :href="session.ssoAccount"
                    target="_blank"
                    rel="noopener"
                    ><Icon name="external" :size="18" /> {{ kt('accountSso') }}</a
                >
                <button v-if="!session.noAuth" type="button" class="btn btn-outlined st" @click="leave">
                    <Icon name="logout" :size="18" /> {{ kt('signOut') }}
                </button>
            </div>
        </div>
        <slot />
    </section>
</template>

<style scoped src="./settingRows.css"></style>
<style scoped>
.ident {
    display: flex;
    align-items: center;
    gap: 16px;
}
.name {
    min-width: 0;
}
.wrap {
    overflow-wrap: anywhere;
}
.av {
    width: 40px;
    height: 40px;
    border-radius: 20px;
    object-fit: cover;
    flex: none;
}
.av.ph {
    display: grid;
    place-items: center;
    background: var(--pc);
    color: var(--on-pc);
    font-weight: 600;
}
</style>
