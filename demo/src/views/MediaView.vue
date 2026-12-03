<script setup lang="ts">
// The kit's media pieces: the player (a video, then a sound with the same controls) and the upload
// queue in every state a file goes through.
import { ref } from 'vue';
import Icon from '@beedywool/kit/components/Icon.vue';
import M3Player from '@beedywool/kit/components/M3Player.vue';
import UploadQueueList, { type QueueRow } from '@beedywool/kit/components/UploadQueueList.vue';
import { toast } from '@beedywool/kit/lib/ui';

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
.stage.audio {
    aspect-ratio: auto;
    height: 160px;
}
</style>
