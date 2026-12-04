<script setup lang="ts">
// A video's Trim tab, like Google Photos' trimmer: one row with play on the left, the filmstrip with
// its two handles (the times over them) and Sound as an icon toggle on the right. Or its Cover tab
// (the same filmstrip, a box on the frame the album shows). The video plays inside the cut.
import Icon from './Icon.vue';
import EditorFilmstrip from './EditorFilmstrip.vue';
import { useSession } from '../lib/editorSession';
import { kt } from '../lib/kitText';

defineProps<{ tool: 'trim' | 'cover'; video: HTMLVideoElement | null; now: number; playing: boolean; busy: boolean }>();
defineEmits<{ play: [] }>();
const s = useSession();
function toggleSound() {
    s.video.mute = !s.video.mute;
    s.commit();
}
</script>

<template>
    <div class="ed-panel">
        <div v-if="tool === 'trim'" class="trim-row">
            <button
                v-tip="playing ? kt('edPauseSpace') : kt('edPlaySpace')"
                type="button"
                class="ed-ib st play"
                :aria-label="playing ? kt('edPause') : kt('edPlay')"
                :disabled="busy"
                @click="$emit('play')"
            >
                <Icon :name="playing ? 'pause' : 'play'" filled />
            </button>
            <EditorFilmstrip mode="trim" :video="video" :now="now" />
            <button
                v-tip="s.video.mute ? kt('edSoundOff') : kt('edSoundOn')"
                type="button"
                class="ed-ib st sound"
                :class="{ off: s.video.mute }"
                :aria-label="s.video.mute ? kt('edSoundOff') : kt('edSoundOn')"
                :aria-pressed="!s.video.mute"
                @click="toggleSound"
            >
                <Icon :name="s.video.mute ? 'volumeOff' : 'volume'" :filled="!s.video.mute" />
            </button>
        </div>
        <template v-else>
            <EditorFilmstrip mode="cover" :video="video" :now="now" />
            <p class="ed-note">{{ kt('edCoverNote') }}</p>
        </template>
    </div>
</template>

<style scoped>
.trim-row {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    /* the handles and the playhead stand out under the strip: the gap to the tabs starts below them */
    padding-bottom: 6px;
}
/* The strip takes the row; the buttons sit level with it (under the times over the handles) */
.trim-row > .film {
    flex: 1;
    min-width: 0;
}
/* The side card: the strip gets the card's whole width, play and sound on a row under it */
:where(.editor.side) .trim-row {
    padding-bottom: 0;
    flex-wrap: wrap;
    justify-content: space-between;
    row-gap: 12px;
}
:where(.editor.side) .trim-row > .film {
    flex-basis: 100%;
    order: -1;
}
.play,
.sound {
    margin-bottom: 4px;
}
.play {
    background: var(--primary);
    color: var(--on-primary);
}
.sound {
    background: var(--secc);
    color: var(--on-secc);
    transition:
        background 0.2s var(--ease),
        color 0.2s var(--ease);
}
.sound.off {
    background: transparent;
    color: var(--on-sv);
    box-shadow: inset 0 0 0 1px var(--outline-v);
}
</style>
