<script setup lang="ts">
// The living reference: every kit component and style, working, with when to use it (the template's
// Components page, plus the kit's pieces that live elsewhere in an app: progress, number fields, the
// FAB, the optional features' cards). The player and the upload queue are on the Media page.
import { onBeforeUnmount, ref } from 'vue';
import Icon, { type IconName } from '@beedywool/kit/components/Icon.vue';
import AppMark from '@beedywool/kit/components/AppMark.vue';
import AppTabs from '@beedywool/kit/components/AppTabs.vue';
import TabPanels from '@beedywool/kit/components/TabPanels.vue';
import Collapse from '@beedywool/kit/components/Collapse.vue';
import CollapsibleCard from '@beedywool/kit/components/CollapsibleCard.vue';
import DurationPicker from '@beedywool/kit/components/DurationPicker.vue';
import FormSection from '@beedywool/kit/components/FormSection.vue';
import M3Dialog from '@beedywool/kit/components/M3Dialog.vue';
import M3Expand from '@beedywool/kit/components/M3Expand.vue';
import M3FullscreenDialog from '@beedywool/kit/components/M3FullscreenDialog.vue';
import M3Grow from '@beedywool/kit/components/M3Grow.vue';
import M3Menu, { type MenuItem } from '@beedywool/kit/components/M3Menu.vue';
import M3Reveal from '@beedywool/kit/components/M3Reveal.vue';
import M3Select from '@beedywool/kit/components/M3Select.vue';
import M3Shape from '@beedywool/kit/components/M3Shape.vue';
import M3Slider from '@beedywool/kit/components/M3Slider.vue';
import M3Switch from '@beedywool/kit/components/M3Switch.vue';
import MinutesChoice from '@beedywool/kit/components/MinutesChoice.vue';
import RollingText from '@beedywool/kit/components/RollingText.vue';
import SectionList from '@beedywool/kit/components/SectionList.vue';
import ShapeLoader from '@beedywool/kit/components/ShapeLoader.vue';
import SkeletonBlock from '@beedywool/kit/components/SkeletonBlock.vue';
import LoadSwap from '@beedywool/kit/components/LoadSwap.vue';
import StatTiles, { type Tile } from '@beedywool/kit/components/StatTiles.vue';
import SwitchRow from '@beedywool/kit/components/SwitchRow.vue';
import CustomChoice from '@beedywool/kit/components/CustomChoice.vue';
import HeightGlide from '@beedywool/kit/components/HeightGlide.vue';
import M3Fab from '@beedywool/kit/components/M3Fab.vue';
import NumField from '@beedywool/kit/components/NumField.vue';
import ProgressBar from '@beedywool/kit/components/ProgressBar.vue';
import SetPinDialog from '@beedywool/kit/components/SetPinDialog.vue';
import NextcloudDialog from '@beedywool/kit/components/NextcloudDialog.vue';
import TelegramDialog from '@beedywool/kit/components/TelegramDialog.vue';
import PushControl from '@beedywool/kit/components/PushControl.vue';
import AppLockSettings from '@beedywool/kit/components/AppLockSettings.vue';
import StorageCard from '@beedywool/kit/components/StorageCard.vue';
import AccessCard from '@beedywool/kit/components/AccessCard.vue';
import AccountMenu from '@beedywool/kit/components/AccountMenu.vue';
import { session } from '@beedywool/kit/lib/api';
import { storage } from '@beedywool/kit/lib/storage';
import { confirmAction, confirmDelete } from '@beedywool/kit/lib/confirm';
import { toast } from '@beedywool/kit/lib/ui';
import type { ShapeKind } from '@beedywool/kit/lib/shapes';

const seg = ref<'day' | 'week' | 'month'>('week');
const tab = ref('overview');
const TABS = [
    { id: 'overview', label: 'Overview', icon: 'home' as IconName },
    { id: 'history', label: 'History', icon: 'history' as IconName, badge: 3 },
    { id: 'settings', label: 'Settings', icon: 'tune' as IconName },
];
const name = ref('Ada Lovelace');
const city = ref('lyon');
// Starts empty: the field shows its placeholder until a city is picked
const destination = ref('');
const CITIES = [
    { value: 'lyon', label: 'Lyon' },
    { value: 'paris', label: 'Paris', hint: 'Capital' },
    { value: 'lisbon', label: 'Lisbon' },
    // A long name: the menu grows to fit up to 320 px, then ends it in an ellipsis with a tooltip
    { value: 'saint-remy', label: 'Saint-Rémy-de-Provence, Bouches-du-Rhône' },
];
const sw1 = ref(true);
const sw2 = ref(false);
const level = ref(60);
const count = ref(2);
const reveal = ref(false);
const grow = ref(false);
const fold = ref(false);
const dialog = ref(false);
const large = ref(false);
const full = ref(false);
const minutes = ref(60);
const random = ref(false);
const range = ref({ min: 60, max: 180 });
const delay = ref(15);
// LoadSwap: a list "fetched" with a chosen wait. A new load is a new subject (the key), a refetch
// keeps the list on screen
const people = ref<string[] | null>(null);
const peopleKey = ref(0);
let peopleTimer: ReturnType<typeof setTimeout> | undefined;
const PEOPLE = ['Ada Lovelace', 'Grace Hopper', 'Alan Turing'];
function fetchPeople(ms: number, fresh: boolean) {
    clearTimeout(peopleTimer);
    if (fresh) {
        people.value = null;
        peopleKey.value++;
    }
    peopleTimer = setTimeout(() => (people.value = [...PEOPLE]), ms);
}
fetchPeople(1200, true);
const MENU: MenuItem[] = [
    { label: 'Edit', icon: 'edit', run: () => toast('Edit') },
    { label: 'Share', icon: 'share', run: () => toast('Share') },
    { label: 'Delete', icon: 'remove', danger: true, run: () => void confirmDelete('this example') },
];
const TILES: Tile[] = [
    { icon: 'timer', label: 'This week', value: '12h', hint: '+3h on last week', hero: true },
    { icon: 'star', label: 'Streak', value: '5 days', hint: 'Best: 9' },
    { icon: 'check', label: 'Done', value: '24', hint: 'Out of 30' },
    { icon: 'bolt', label: 'Best day', value: '3h', hint: 'Tuesday' },
];
const SHAPES: ShapeKind[] = ['cookie', 'clover', 'sunny', 'flower', 'burst'];
const ICONS: IconName[] = [
    'home',
    'gallery',
    'settings',
    'profile',
    'inbox',
    'plus',
    'edit',
    'remove',
    'check',
    'close',
    'back',
    'more',
    'search',
    'send',
    'copy',
    'share',
    'download',
    'upload',
    'reset',
    'external',
    'logout',
    'drag',
    'tune',
    'random',
    'chevron',
    'alert',
    'info',
    'done',
    'offline',
    'bell',
    'bellOn',
    'bellOff',
    'list',
    'label',
    'calendar',
    'clock',
    'timer',
    'history',
    'box',
    'key',
    'lock',
    'lockOpen',
    'pin',
    'fingerprint',
    'shield',
    'storage',
    'cloud',
    'update',
    'devices',
    'palette',
    'sun',
    'moon',
    'star',
    'bolt',
];
// The account menu needs someone signed in and connections with their space: the demo has no server
if (!session.user) {
    session.noAuth = false;
    session.user = { sub: '1', email: 'ada@example.com', name: 'Ada Lovelace', picture: '', admin: true };
}
storage.value ??= {
    drive: {
        configured: true,
        account: { email: 'ada@gmail.com', name: 'Ada', connected: 0, error: null, used: 13.6e9, limit: 15e9 } as never,
    },
    telegram: {
        configured: true,
        account: { name: 'Ada', username: 'ada', phone: '+44 •••• 12', error: null },
    },
    nextcloud: {
        configured: true,
        account: {
            server: 'cloud.example.com',
            user: 'ada',
            name: 'Ada',
            email: '',
            connected: 0,
            error: null,
            used: 42e9,
            limit: 100e9,
        } as never,
    },
    favorite: 'nextcloud',
};
const filled = ref(false);

// The kit's other pieces
const progress = ref(0.4);
const price = ref<number | null>(12.5);
const snooze = ref<number | null>(30);
const notes = ref(['First note.']);
const pinOpen = ref(false);
const ncOpen = ref(false);
const tgOpen = ref(false);

// RollingText: a clock that counts down
const left = ref(3725);
const timer = setInterval(() => (left.value = left.value > 0 ? left.value - 1 : 3725), 1000);
onBeforeUnmount(() => clearInterval(timer));
const clock = (s: number) =>
    `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

async function ask() {
    if (await confirmAction('Send the report?', 'It goes to everyone on this example list.', 'Send'))
        toast('Report sent', false, { label: 'Undo', run: () => toast('Undone') });
}
</script>

<template>
    <div class="page">
        <div class="page-title">
            <h1>Components</h1>
            <span class="muted">Everything shared, working. The rules are in docs/design.md.</span>
        </div>

        <div class="cols">
            <div class="col">
                <section class="card" data-ref="buttons">
                    <div class="card-head">
                        <Icon name="bolt" />
                        <h2>Buttons</h2>
                    </div>
                    <p class="muted small rule">
                        Filled for the one main action of a view, tonal for the others, outlined for a destructive or
                        secondary one, text in dialogs and small rows. 40 px pills; large (48 px) for a page's main
                        action on a phone.
                    </p>
                    <div class="wrap">
                        <button type="button" class="btn btn-filled st"><Icon name="plus" :size="18" /> Filled</button>
                        <button type="button" class="btn btn-tonal st"><Icon name="reset" :size="18" /> Tonal</button>
                        <button type="button" class="btn btn-outlined st">Outlined</button>
                        <button type="button" class="btn btn-text st">Text</button>
                        <button type="button" class="btn btn-danger st">
                            <Icon name="remove" :size="18" /> Danger
                        </button>
                        <button type="button" class="btn btn-filled st" disabled>Disabled</button>
                    </div>
                    <div class="wrap">
                        <button type="button" class="btn btn-filled btn-lg st">
                            <Icon name="send" :size="20" /> Large
                        </button>
                        <button
                            v-tip="'Icon button, with a tooltip'"
                            type="button"
                            class="icon-btn st"
                            aria-label="More"
                        >
                            <Icon name="more" />
                        </button>
                        <button
                            v-tip="'Close button of every window'"
                            type="button"
                            class="close-btn st"
                            aria-label="Close"
                        >
                            <Icon name="close" />
                        </button>
                    </div>
                    <p class="muted small rule">
                        Actions that belong together: a connected group, 2 px apart, rounded on the outer ends.
                    </p>
                    <div class="btn-group" role="group" aria-label="Zoom">
                        <button type="button" class="btn btn-tonal st">Smaller</button>
                        <button type="button" class="btn btn-tonal st"><Icon name="reset" :size="18" /> Reset</button>
                        <button type="button" class="btn btn-tonal st"><Icon name="plus" :size="18" /> Bigger</button>
                    </div>
                </section>

                <section class="card" data-ref="groups">
                    <div class="card-head">
                        <Icon name="tune" />
                        <h2>Button groups and chips</h2>
                    </div>
                    <p class="muted small rule">
                        A connected button group picks one of a few options: the chosen one becomes a full pill. Chips
                        label a state; outlined chips are quieter.
                    </p>
                    <div class="segmented" role="radiogroup" aria-label="Period">
                        <button
                            v-for="p in ['day', 'week', 'month'] as const"
                            :key="p"
                            type="button"
                            role="radio"
                            class="st"
                            :class="{ on: seg === p }"
                            :aria-checked="seg === p"
                            @click="seg = p"
                        >
                            <Icon v-if="seg === p" name="check" :size="18" /> {{ p[0]!.toUpperCase() + p.slice(1) }}
                        </button>
                    </div>
                    <div class="wrap">
                        <span class="chip"><Icon name="check" :size="16" /> Chip</span>
                        <span class="chip chip-outline"><Icon name="clock" :size="16" /> Outline</span>
                        <span class="chip tone tone-primary">Primary</span>
                        <span class="chip tone tone-tertiary">Tertiary</span>
                        <span class="chip tone tone-ok">Ok</span>
                        <span class="chip tone tone-warn">Warn</span>
                        <span class="chip tone tone-bad">Bad</span>
                    </div>
                </section>

                <section class="card" data-ref="fields">
                    <div class="card-head">
                        <Icon name="edit" />
                        <h2>Fields</h2>
                    </div>
                    <p class="muted small rule">
                        Filled M3 fields (56 px, label above the value, line under it that turns primary on focus). The
                        rounded search field is for a page's main input. A select that starts empty shows a placeholder.
                        Counters sit in a tile of the same height.
                    </p>
                    <label class="field"
                        ><Icon name="search" /><input placeholder="Search" aria-label="Search"
                    /></label>
                    <div class="tiles">
                        <label class="tf"><span class="lbl">Name</span><input v-model="name" /></label>
                        <M3Select v-model="city" :options="CITIES" label="City" />
                    </div>
                    <div class="tiles">
                        <M3Select
                            v-model="destination"
                            :options="CITIES"
                            label="Destination"
                            placeholder="Choose a city"
                        />
                    </div>
                    <div class="tiles">
                        <div class="step-tile">
                            <Icon name="person" :size="20" /><span class="lbl">Travellers</span>
                            <button
                                type="button"
                                class="icon-btn st"
                                aria-label="Fewer"
                                :disabled="count <= 1"
                                @click="count--"
                            >
                                <Icon name="close" :size="18" />
                            </button>
                            <b>{{ count }}</b>
                            <button type="button" class="icon-btn st" aria-label="More" @click="count++">
                                <Icon name="plus" :size="18" />
                            </button>
                        </div>
                    </div>
                </section>

                <section class="card" data-ref="switches">
                    <div class="card-head">
                        <Icon name="check" />
                        <h2>Switches and sliders</h2>
                    </div>
                    <p class="muted small rule">
                        An option is a row with a switch: the whole row toggles it. A bare switch only in a dense row of
                        its own.
                    </p>
                    <div class="linked">
                        <SwitchRow v-model="sw1" icon="bell" label="Notifications" hint="The whole row is the target" />
                        <SwitchRow v-model="sw2" icon="lock" label="App lock" hint="Off here" />
                    </div>
                    <div class="setting">
                        <div class="grow">Bare switch</div>
                        <M3Switch v-model="sw2" label="Bare switch" />
                    </div>
                    <div class="setting slider-row">
                        <span id="demo-level" class="label">Level</span>
                        <M3Slider
                            v-model="level"
                            class="grow"
                            :step="5"
                            labelledby="demo-level"
                            :value-text="`${level} %`"
                        />
                        <span class="muted small pct">{{ level }} %</span>
                    </div>
                    <div class="setting slider-row">
                        <span class="label">Off</span>
                        <M3Slider :model-value="30" class="grow" label="Off" disabled />
                        <span class="muted small pct">30 %</span>
                    </div>
                </section>

                <section class="card" data-ref="tabs">
                    <div class="card-head">
                        <Icon name="list" />
                        <h2>Tabs</h2>
                    </div>
                    <p class="muted small rule">
                        Primary tabs for a page's sections: an indicator under the active one. On a phone the icon goes
                        above the label; the row scrolls sideways (hidden side fades) instead of cutting a label.
                    </p>
                    <AppTabs v-model="tab" :tabs="TABS" label="Example sections" />
                    <TabPanels :panel="tab">
                        <p v-if="tab === 'overview'" class="muted small">A short tab: one line.</p>
                        <div v-else class="vstack">
                            <p class="muted small">
                                A longer tab: switching back to the short one shrinks the card smoothly instead of
                                jumping.
                            </p>
                            <SkeletonBlock kind="rows" :count="3" />
                        </div>
                    </TabPanels>
                </section>

                <!-- StatTiles is a card itself; 4 tiles as 2 × 2 leave no hole -->
                <StatTiles title="Stat tiles" icon="timer" :tiles="TILES" :cols="2" data-ref="stats" />

                <section class="card" data-ref="progress">
                    <div class="card-head">
                        <Icon name="upload" />
                        <h2>Progress and numbers</h2>
                    </div>
                    <p class="muted small rule">
                        A progress bar for a known share; without a value it sweeps. Number fields take a comma or a dot
                        and say when a value is out of range.
                    </p>
                    <ProgressBar :value="progress" label="Upload" />
                    <ProgressBar :value="null" label="Waiting" />
                    <div class="wrap">
                        <button type="button" class="btn btn-tonal st" @click="progress = (progress + 0.2) % 1.2">
                            <Icon name="plus" :size="18" /> Advance
                        </button>
                    </div>
                    <div class="tiles">
                        <NumField v-model="price" label="Price" suffix="€" :min="0" :max="100" placeholder="Any" />
                    </div>
                    <div class="segmented" role="radiogroup" aria-label="Snooze">
                        <button
                            v-for="p in [10, 30]"
                            :key="p"
                            type="button"
                            role="radio"
                            class="st"
                            :class="{ on: snooze === p }"
                            :aria-checked="snooze === p"
                            @click="snooze = p"
                        >
                            {{ p }} min
                        </button>
                        <CustomChoice v-model="snooze" :presets="[10, 30]" title="Snooze" />
                    </div>
                </section>

                <section class="card" data-ref="glide">
                    <div class="card-head">
                        <Icon name="list" />
                        <h2>Height glide</h2>
                    </div>
                    <p class="muted small rule">Content that changes in place: what's below glides to its place.</p>
                    <HeightGlide>
                        <div class="vstack">
                            <p v-for="(n, i) in notes" :key="i" class="note">{{ n }}</p>
                        </div>
                    </HeightGlide>
                    <div class="wrap">
                        <button type="button" class="btn btn-tonal st" @click="notes.push(`Note ${notes.length + 1}.`)">
                            <Icon name="plus" :size="18" /> Add
                        </button>
                        <button type="button" class="btn btn-text st" :disabled="notes.length < 2" @click="notes.pop()">
                            Remove
                        </button>
                    </div>
                </section>

                <section class="card" data-ref="push">
                    <div class="card-head">
                        <Icon name="bell" />
                        <h2>Notifications</h2>
                    </div>
                    <PushControl base="/push" about="A line when an example changes." />
                </section>

                <section class="card" data-ref="applock">
                    <div class="card-head">
                        <Icon name="pin" />
                        <h2>App lock</h2>
                    </div>
                    <AppLockSettings />
                    <div class="wrap">
                        <button type="button" class="btn btn-tonal st" @click="pinOpen = true">PIN dialog</button>
                    </div>
                </section>
            </div>

            <div class="col">
                <section class="card" data-ref="windows">
                    <div class="card-head">
                        <Icon name="more" />
                        <h2>Menus, dialogs, feedback</h2>
                        <M3Menu :items="MENU" label="Example actions" />
                    </div>
                    <p class="muted small rule">
                        Overflow menu for secondary actions. A floating dialog for a short task; the full-screen dialog
                        (full screen on a phone) for a big one with lots of content or actions. Ask before deleting; a
                        snackbar confirms an action (with Undo when it can be undone).
                    </p>
                    <div class="wrap">
                        <button type="button" class="btn btn-tonal st" @click="dialog = true">Dialog</button>
                        <button type="button" class="btn btn-tonal st" @click="large = true">Large dialog</button>
                        <button type="button" class="btn btn-tonal st" @click="full = true">Full-screen dialog</button>
                        <button
                            type="button"
                            class="btn btn-tonal st"
                            @click="confirmDelete('this example', 'Nothing happens: it is an example.')"
                        >
                            Confirm delete
                        </button>
                        <button type="button" class="btn btn-tonal st" @click="ask">Confirm and snackbar</button>
                    </div>
                </section>

                <section class="card" data-ref="folding">
                    <div class="card-head">
                        <Icon name="chevron" />
                        <h2>Folding</h2>
                    </div>
                    <p class="muted small rule">
                        Things never pop in or out: they fold open and shut in height (what's below slides along) and
                        fade. Expand for a disclosure, Reveal for something that stays mounted, Grow or Collapse for
                        v-if content.
                    </p>
                    <M3Expand>
                        <template #summary>More details (Expand)</template>
                        <p class="muted">Hidden content folds open in height, then may overflow (menus, pickers).</p>
                    </M3Expand>
                    <SwitchRow v-model="reveal" label="Reveal" hint="Stays mounted, slides and fades" />
                    <M3Reveal :show="reveal"><p class="note">Revealed. Below moves along.</p></M3Reveal>
                    <SwitchRow v-model="grow" label="Grow" hint="v-if content, grows open and folds away" />
                    <M3Grow><p v-if="grow" class="note">Grown in place.</p></M3Grow>
                    <SwitchRow v-model="fold" label="Collapse" hint="Height, fade and the gap before it" />
                    <Collapse><p v-if="fold" class="note">Folded open, gap included.</p></Collapse>
                </section>

                <CollapsibleCard id="example" icon="calendar" title="Collapsible card" summary="3 events">
                    <p class="muted">
                        The whole header is the toggle; folded, it shows a one-line summary. Open or closed is
                        remembered per card on this device.
                    </p>
                </CollapsibleCard>

                <section class="card" data-ref="sections">
                    <div class="card-head">
                        <Icon name="tune" />
                        <h2>Form sections</h2>
                    </div>
                    <p class="muted small rule">
                        A long form is a connected list of sections (2 px apart, rounded ends): each shows what's chosen
                        in one line, and opens its fields below it.
                    </p>
                    <SectionList>
                        <FormSection icon="calendar" title="When" :summary="`${minutes} min`" open>
                            <DurationPicker
                                v-model="minutes"
                                v-model:random="random"
                                v-model:range="range"
                                label="Duration"
                                allow-random
                            />
                        </FormSection>
                        <FormSection icon="clock" title="Reminder" :summary="delay ? `${delay} min before` : 'None'">
                            <MinutesChoice v-model="delay" label="Reminder" />
                        </FormSection>
                    </SectionList>
                </section>

                <section class="card" data-ref="loading">
                    <div class="card-head">
                        <Icon name="reset" />
                        <h2>Loading</h2>
                    </div>
                    <p class="muted small rule">
                        A skeleton shaped like what comes while a card loads (it keeps its height); the morphing shape
                        loader for a wait in place, small inside a button.
                    </p>
                    <div class="wrap loaders">
                        <ShapeLoader label="Loading" />
                        <ShapeLoader contained label="Loading" />
                        <button type="button" class="btn btn-filled st">
                            <ShapeLoader small label="Saving" /> Saving
                        </button>
                    </div>
                    <SkeletonBlock kind="rows" :count="2" />
                    <SkeletonBlock kind="tiles" :count="3" />
                    <p class="muted small rule">
                        LoadSwap: nothing for 300 ms (the place is kept), then the skeleton for at least 500 ms, then a
                        cross-fade to the content; a refetch keeps the content.
                    </p>
                    <div class="wrap">
                        <button type="button" class="btn btn-tonal st" @click="fetchPeople(150, true)">
                            Quick load
                        </button>
                        <button type="button" class="btn btn-tonal st" @click="fetchPeople(1500, true)">
                            Slow load
                        </button>
                        <button type="button" class="btn btn-text st" @click="fetchPeople(1500, false)">Refetch</button>
                    </div>
                    <LoadSwap :key="peopleKey" :ready="people !== null">
                        <template #skeleton><SkeletonBlock kind="rows" :count="3" /></template>
                        <div class="demo-people">
                            <div v-for="n in people" :key="n" class="row demo-person">
                                <span class="demo-av">{{ n[0] }}</span>
                                <span class="demo-who">
                                    <span>{{ n }}</span>
                                    <span class="muted small">Editor</span>
                                </span>
                            </div>
                        </div>
                    </LoadSwap>
                </section>

                <section class="card" data-ref="shapes">
                    <div class="card-head">
                        <Icon name="star" />
                        <h2>Shapes and motion</h2>
                    </div>
                    <p class="muted small rule">
                        M3 Expressive shapes for marks, empty states and loaders; the app's mark is a cookie with its
                        glyph. Numbers that change roll like an odometer.
                    </p>
                    <div class="wrap shapes">
                        <span v-for="k in SHAPES" :key="k" class="shape"
                            ><M3Shape :kind="k" :size="56" fill="var(--pc)" /><span class="muted small">{{
                                k
                            }}</span></span
                        >
                        <span class="shape"><AppMark :size="56" /><span class="muted small">mark</span></span>
                    </div>
                    <p class="clock"><RollingText :text="clock(left)" /></p>
                </section>

                <section class="card" data-ref="icons">
                    <div class="card-head">
                        <Icon name="gallery" />
                        <h2>Icons</h2>
                        <SwitchRow v-model="filled" label="Filled" class="mini" />
                    </div>
                    <p class="muted small rule">
                        Material Symbols Rounded, from the self-hosted subset (tools/build-icons.sh). Outlined by
                        default; filled for the current section and chosen states.
                    </p>
                    <div class="icons">
                        <span v-for="n in ICONS" :key="n" v-tip="n" class="ic"
                            ><Icon :name="n" :filled="filled"
                        /></span>
                    </div>
                </section>

                <section class="card" data-ref="connections">
                    <div class="card-head">
                        <Icon name="storage" />
                        <h2>Connections</h2>
                    </div>
                    <StorageCard />
                    <div class="wrap">
                        <button type="button" class="btn btn-tonal st" @click="ncOpen = true">Nextcloud dialog</button>
                        <button type="button" class="btn btn-tonal st" @click="tgOpen = true">Telegram dialog</button>
                    </div>
                </section>

                <section class="card" data-ref="account-menu">
                    <div class="card-head">
                        <Icon name="person" />
                        <h2>Account menu</h2>
                        <span class="grow" />
                        <AccountMenu storage />
                    </div>
                    <p class="muted small rule">
                        AccountMenu: the picture opens who is signed in and, with <code>storage</code>, each
                        connection's space; a star by where new files go first.
                    </p>
                </section>

                <AccessCard />
            </div>
        </div>

        <M3Dialog v-model="dialog" title="Rename">
            <label class="tf"><span class="lbl">Name</span><input v-model="name" /></label>
            <template #actions>
                <span class="spacer" />
                <button type="button" class="btn btn-text st" @click="dialog = false">Cancel</button>
                <button type="button" class="btn btn-filled st" @click="dialog = false">Save</button>
            </template>
        </M3Dialog>
        <!-- sheet: a long task; on a phone a large floating card, never glued to the bottom -->
        <M3Dialog v-model="large" title="Print options" sheet>
            <div class="vstack">
                <M3Select v-model="city" :options="CITIES" label="City" />
                <label class="tf"><span class="lbl">Note</span><input placeholder="Anything to add" /></label>
                <div class="linked">
                    <SwitchRow v-model="sw1" icon="bell" label="Remind me" hint="A notification the day before" />
                    <SwitchRow v-model="sw2" icon="lock" label="Private" hint="Only you see it" />
                </div>
            </div>
            <template #actions>
                <span class="spacer" />
                <button type="button" class="btn btn-text st" @click="large = false">Cancel</button>
                <button type="button" class="btn btn-filled st" @click="large = false">Save</button>
            </template>
        </M3Dialog>
        <SetPinDialog v-model="pinOpen" />
        <NextcloudDialog v-model="ncOpen" />
        <TelegramDialog v-model="tgOpen" />
        <M3Fab icon="plus" label="New item" @click="full = true" />
        <M3FullscreenDialog v-model="full" title="New item">
            <template #header
                ><button v-tip="'Delete'" type="button" class="icon-btn st" aria-label="Delete" @click="full = false">
                    <Icon name="remove" /></button
            ></template>
            <template #action
                ><button type="button" class="btn btn-filled st" @click="full = false">Save</button></template
            >
            <div class="vstack">
                <label class="tf"><span class="lbl">Title</span><input placeholder="What is it?" /></label>
                <M3Select v-model="city" :options="CITIES" label="City" />
                <SwitchRow v-model="sw1" icon="bell" label="Remind me" />
            </div>
        </M3FullscreenDialog>
    </div>
</template>

<style scoped>
/* The same box as SkeletonBlock's rows (styles.css .row rows, 12 px apart, 4 px above and below) */
.demo-people {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 0;
}
.demo-person > * {
    flex: none;
}
.demo-av {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 20px;
    background: var(--secc);
    color: var(--on-secc);
    font-weight: 500;
}
.demo-who {
    display: flex;
    flex-direction: column;
    justify-content: center;
    height: 40px;
    line-height: 1.3;
}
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
@media (max-width: 900px) {
    .cols {
        flex-direction: column;
        align-items: stretch;
    }
}
.card {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.card-head {
    margin-bottom: 0;
}
.rule {
    margin: -4px 0 0;
}
.wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.vstack {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.setting {
    display: flex;
    align-items: center;
    gap: 16px;
}
.slider-row .label {
    width: 48px;
    flex: none;
}
.slider-row .grow {
    flex: 1;
}
.slider-row .pct {
    width: 4.5ch;
    text-align: right;
    font-variant-numeric: tabular-nums;
}
.note {
    margin: 0;
    padding: 12px 16px;
    border-radius: 16px;
    background: var(--sch);
}
.loaders {
    gap: 20px;
}
.shapes {
    gap: 16px;
}
.shape {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
}
.clock {
    margin: 0;
    font-size: 34px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
}
.icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
    gap: 4px;
}
.ic {
    display: grid;
    place-items: center;
    height: 44px;
    border-radius: 12px;
    background: var(--sch);
    color: var(--on-surface);
}
.mini {
    min-height: 40px !important;
    padding: 4px 10px !important;
}
.spacer {
    flex: 1;
}
</style>
