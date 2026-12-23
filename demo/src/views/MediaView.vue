<script setup lang="ts">
// The kit's media pieces: the viewer (a grid of tiles flying into it, details beside or under the
// picture, an Edit action), the editor (a picture with stickers, a video with Trim and Cover), the
// side-by-side setting, the player (a video, then a sound with the same controls) and the upload
// queue in every state a file goes through. `?view=0` opens the viewer, `?edit=image|video` the editor.
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import Icon from '@beedywool/kit/components/Icon.vue';
import M3Player from '@beedywool/kit/components/M3Player.vue';
import MediaViewer, { type ViewerItem } from '@beedywool/kit/components/MediaViewer.vue';
import MediaEditor, { type EditorAction, type EditorContext } from '@beedywool/kit/components/MediaEditor.vue';
import SideBySideSetting from '@beedywool/kit/components/SideBySideSetting.vue';
import UploadQueueList, { type QueueRow } from '@beedywool/kit/components/UploadQueueList.vue';
import { glyphStickers } from '@beedywool/kit/lib/editorStickers';
import { toast } from '@beedywool/kit/lib/ui';
import SwitchRow from '@beedywool/kit/components/SwitchRow.vue';
import { edge } from '../edge';

const route = useRoute();
const ITEMS: (ViewerItem & { place: string; taken: string })[] = [
    {
        kind: 'image',
        src: '/sample-sunset.jpg',
        poster: '/sample-sunset-thumb.jpg',
        title: 'Sunset.jpg',
        width: 1600,
        height: 1067,
        place: 'The bay',
        taken: '2 May, 20:41',
    },
    {
        kind: 'image',
        src: '/sample-lake.jpg',
        poster: '/sample-lake-thumb.jpg',
        title: 'Lake.jpg',
        width: 1200,
        height: 1600,
        place: 'Mountain lake',
        taken: '14 Aug, 11:02',
    },
    {
        kind: 'video',
        src: '/sample.webm',
        title: 'Test pattern.webm',
        width: 1280,
        height: 720,
        place: 'The studio',
        taken: '3 Dec, 19:37',
    },
    {
        kind: 'image',
        src: '/sample-dusk.jpg',
        poster: '/sample-dusk-thumb.jpg',
        title: 'Dusk.jpg',
        width: 1600,
        height: 900,
        place: 'The hills',
        taken: '9 Nov, 17:15',
    },
];
const index = ref<number | null>(route.query.view !== undefined ? Number(route.query.view) || 0 : null);

// The editor: a picture with a few glyph stickers (in the demo's icon subset), or the video
const STICKERS = glyphStickers(['favorite', 'star', 'pets', 'bolt', 'mood', 'celebration']);
const editing = ref<{ kind: 'image' | 'video'; src: string; name: string } | null>(
    route.query.edit === 'video'
        ? { kind: 'video', src: '/sample.webm', name: 'Test pattern.webm' }
        : route.query.edit !== undefined
          ? { kind: 'image', src: '/sample-sunset.jpg', name: 'Sunset.jpg' }
          : null
);
function edit(it: ViewerItem) {
    editing.value = { kind: it.kind === 'image' ? 'image' : 'video', src: it.src, name: it.title ?? '' };
}
/** The demo's save: the new picture made, then only a toast (no server here) */
async function save(ctx: EditorContext) {
    if (!ctx.session.changed) return toast('Nothing changed.');
    await ctx.run(async (progress) => {
        if (editing.value?.kind === 'image') {
            const made = await ctx.picture();
            if (!made) return;
            progress('Saving…');
            toast(`Made ${made.file.name}, ${made.size.w} × ${made.size.h}.`);
        } else toast('A server makes the video (Frames).');
        ctx.close();
    });
}
const ACTIONS: EditorAction[] = [
    {
        label: 'Download',
        icon: 'download',
        run: async (ctx) => {
            const made = await ctx.picture();
            if (made) toast(`${made.file.name} ready.`);
        },
    },
];

const MB = 1024 * 1024;
const jobs = ref<QueueRow[]>([
    { key: 1, name: 'Beach.jpg', kind: 'image', status: 'done', size: 4 * MB, sent: 4 * MB, error: '' },
    { key: 2, name: 'Birthday.mp4', kind: 'video', status: 'sending', size: 120 * MB, sent: 46 * MB, error: '' },
    { key: 3, name: 'Hike.mov', kind: 'video', status: 'preparing', size: 80 * MB, sent: 0, error: '' },
    { key: 4, name: 'Notes.m4a', kind: 'audio', status: 'waiting', size: 9 * MB, sent: 0, error: '' },
    { key: 5, name: 'Old scan.png', kind: 'image', status: 'failed', size: 2 * MB, sent: 0, error: 'Not a picture.' },
]);
const retry = (j: QueueRow) => {
    j.status = 'waiting';
    j.error = '';
};
const cancel = (j: QueueRow) => (jobs.value = jobs.value.filter((x) => x !== j));
</script>

<template>
    <div class="page">
        <div class="page-title">
            <h1>Media</h1>
            <span class="muted">The player and the upload queue.</span>
        </div>

        <div class="cols">
            <div class="col">
                <section class="card" data-ref="viewer">
                    <div class="card-head">
                        <Icon name="gallery" />
                        <h2>Viewer and editor</h2>
                    </div>
                    <p class="muted small rule">
                        A tile flies into the viewer; swipe, zoom, full screen. The details go beside the picture on a
                        wide screen or an open foldable. Edit opens the editor.
                    </p>
                    <SwitchRow v-model="edge" label="Edge to edge" />
                    <div class="tiles">
                        <button
                            v-for="(it, i) in ITEMS"
                            :key="it.src"
                            type="button"
                            class="tile"
                            :aria-label="it.title"
                            @click="index = i"
                        >
                            <img v-if="it.poster" :src="it.poster" alt="" />
                            <span v-else class="vid-tile"><Icon name="video" /></span>
                        </button>
                    </div>
                    <div class="row">
                        <button type="button" class="btn btn-tonal st" @click="edit(ITEMS[1]!)">
                            <Icon name="edit" :size="18" /> Edit a picture
                        </button>
                        <button type="button" class="btn btn-tonal st" @click="edit(ITEMS[2]!)">
                            <Icon name="video" :size="18" /> Edit the video
                        </button>
                    </div>
                    <SideBySideSetting />
                </section>
                <section class="card" data-ref="player">
                    <div class="card-head">
                        <Icon name="video" />
                        <h2>Player</h2>
                    </div>
                    <p class="muted small rule">
                        M3 controls instead of the browser's: seek, play, ±10 s, volume, speed, picture in picture, full
                        screen. An app plugs in what the browser can't play (HLS) and its own sync.
                    </p>
                    <div class="stage"><M3Player :source="{ src: '/sample.webm' }" label="Test pattern" /></div>
                    <p class="muted small rule">A sound plays with the same controls.</p>
                    <div class="stage audio"><M3Player :source="{ src: '/sample.opus' }" label="A tone" /></div>
                </section>
            </div>
            <div class="col">
                <section class="card" data-ref="uploads">
                    <div class="card-head">
                        <Icon name="upload" />
                        <h2>Upload queue</h2>
                    </div>
                    <UploadQueueList
                        :jobs="jobs"
                        summary
                        @retry="retry"
                        @cancel="cancel"
                        @pause-all="toast('Paused.')"
                        @retry-failed="toast('Retrying.')"
                    />
                </section>
            </div>
        </div>

        <MediaViewer v-model:index="index" :items="ITEMS" side :edge="edge">
            <template v-if="edge" #title="{ index: i }">
                <span>{{ ITEMS[i ?? 0]?.taken }}</span>
                <span class="small">{{ ITEMS[i ?? 0]?.place }}</span>
            </template>
            <template #dock="{ item, detailsOpen, toggleDetails }">
                <button
                    v-tip="'Details'"
                    type="button"
                    class="icon-btn st"
                    aria-label="Details"
                    :aria-expanded="detailsOpen"
                    @click="toggleDetails"
                >
                    <Icon name="info" />
                </button>
                <button v-if="item" type="button" class="btn btn-filled st" @click="edit(item)">
                    <Icon name="edit" /> Edit
                </button>
            </template>
            <template #actions="{ item }">
                <button
                    v-if="item && !edge"
                    v-tip="'Edit'"
                    type="button"
                    class="icon-btn st"
                    aria-label="Edit"
                    @click="edit(item)"
                >
                    <Icon name="edit" />
                </button>
            </template>
            <template #details="{ index: i }">
                <div class="info">
                    <h3>{{ ITEMS[i ?? 0]?.title }}</h3>
                    <p><Icon name="calendar" :size="18" /> {{ ITEMS[i ?? 0]?.taken }}</p>
                    <p><Icon name="location" :size="18" /> {{ ITEMS[i ?? 0]?.place }}</p>
                    <p class="muted small">
                        {{ ITEMS[i ?? 0]?.width }} × {{ ITEMS[i ?? 0]?.height }} · drag the handle to resize
                    </p>
                </div>
            </template>
        </MediaViewer>
        <Teleport to="body">
            <MediaEditor
                v-if="editing"
                :key="editing.src"
                :kind="editing.kind"
                :src="editing.src"
                :name="editing.name"
                :duration="10"
                :stickers="STICKERS"
                :actions="ACTIONS"
                :edge="edge"
                @save="save"
                @close="editing = null"
            />
        </Teleport>
    </div>
</template>

<style scoped>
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
.stage {
    aspect-ratio: 16 / 9;
    border-radius: 16px;
    overflow: hidden;
    background: var(--stage, #000);
}
.tiles {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
}
.tile {
    aspect-ratio: 1;
    padding: 0;
    border: none;
    border-radius: 12px;
    overflow: hidden;
    background: var(--sch);
    cursor: pointer;
}
.tile img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}
.vid-tile {
    display: grid;
    place-items: center;
    height: 100%;
}
.row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.info h3 {
    margin: 8px 0 12px;
    font-size: 18px;
}
.info p {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 10px;
}
.stage.audio {
    aspect-ratio: auto;
    height: 160px;
}
</style>
