<script setup lang="ts" generic="J extends QueueRow">
// An upload queue (Frames' and Stash's, reconciled): with `summary`, its title, the total progress
// and the bytes sent, then the actions for the whole queue (Pause all or Resume all, Retry failed,
// Choose files after a reload), then one row per file, failures first: its icon, name, where it goes,
// its line ("3.2 MB of 12 MB", or the server's message) and bar, and its own actions. Rows fold in
// and out.
//
// The queue itself stays in the app (the network, IndexedDB, where files go): the app passes its
// jobs and its words (`line`, `where`, `title`, `count`), and an action shows only when the app
// handles its event (`@pause-all`, `@retry`, `@choose-file`…). Pure rules: lib/uploadQueue.ts.
import { computed } from 'vue';
import Icon, { type IconName } from './Icon.vue';
import ProgressBar from './ProgressBar.vue';
import { foldHooks } from '../lib/collapse';
import { kt } from '../lib/kitText';
import {
    bytesOf,
    jobFraction,
    jobLine,
    queueBytes,
    queueCounts,
    queueProgress,
    queueTitle,
    sortJobs,
    type JobStatus,
    type JobView,
} from '../lib/uploadQueue';

export interface QueueRow extends JobView {
    key: number;
    name: string;
    /** 'image', 'video', 'audio'… (fileKind): the icon while it goes up */
    kind?: string;
}

const props = withDefaults(
    defineProps<{
        jobs: readonly J[];
        /** The title, total bar and bytes above the rows (Frames' panel; Stash titles its bubble) */
        summary?: boolean;
        /** Offline: what waits says it waits for the connection */
        online?: boolean;
        /** The app's own line for a file (null: the kit's, jobLine) */
        line?: (j: J) => string | null | undefined;
        /** Where a file goes, before its line ("Trip · 3 MB of 12 MB"); none: just the line */
        where?: (j: J) => string | null | undefined;
        /** The app's own icon for a file (null: the kit's by state and kind) */
        icon?: (j: J) => IconName | null | undefined;
        /** "3 files" in the app's words, for the title */
        count?: (n: number) => string;
        /** The app's own title (null: the kit's, queueTitle) */
        title?: (jobs: readonly J[]) => string | null | undefined;
        // Declared as props, not emits, so the list knows which actions the app handles
        onRetry?: (j: J) => void;
        onCancel?: (j: J) => void;
        onChooseFile?: (j: J) => void;
        onPauseAll?: () => void;
        onResumeAll?: () => void;
        onRetryFailed?: () => void;
        onChooseFiles?: () => void;
    }>(),
    {
        summary: false,
        online: true,
        line: undefined,
        where: undefined,
        icon: undefined,
        count: undefined,
        title: undefined,
        onRetry: undefined,
        onCancel: undefined,
        onChooseFile: undefined,
        onPauseAll: undefined,
        onResumeAll: undefined,
        onRetryFailed: undefined,
        onChooseFiles: undefined,
    }
);

const rows = computed(() => sortJobs(props.jobs));
const counts = computed(() => queueCounts(props.jobs));
const progress = computed(() => queueProgress(props.jobs));
const totals = computed(() => {
    const b = queueBytes(props.jobs);
    return bytesOf(b.sent, b.size);
});
const heading = computed(() => queueTitle(props.jobs, { count: props.count, own: props.title }));
const pct = (n: number) => `${Math.round(n * 100)}%`;

const STATE_ICON: Partial<Record<JobStatus, IconName>> = {
    done: 'done',
    failed: 'alert',
    needsFile: 'fileAgain',
    paused: 'pause',
};
const KIND_ICON: Record<string, IconName> = { video: 'video', image: 'photo', audio: 'volume' };
const iconOf = (j: J): IconName => props.icon?.(j) ?? STATE_ICON[j.status] ?? KIND_ICON[j.kind ?? ''] ?? 'upload';

function lineOf(j: J) {
    const l = jobLine(j, { online: props.online, own: props.line });
    const w = props.where?.(j);
    return w ? `${w} · ${l}` : l;
}
// A bar while it moves or waits half-sent; a sweep while it is read or checked (no bytes yet)
const barOf = (j: J): number | null | false =>
    j.status === 'sending' || j.status === 'saving' || j.status === 'paused'
        ? jobFraction(j)
        : j.status === 'preparing' || j.status === 'checking'
          ? null
          : false;
const barValue = (j: J) => {
    const b = barOf(j);
    return b === false ? null : b;
};
// Stopping something under way, removing what waits or failed
const cancelWord = (j: J) =>
    j.status === 'sending' || j.status === 'saving' || j.status === 'preparing' || j.status === 'checking'
        ? kt('uploadStop')
        : kt('uploadRemove');
</script>

<template>
    <div class="uq">
        <div v-if="summary" class="sum" aria-live="polite">
            <div class="sum-line">
                <span class="t">{{ heading }}</span>
                <span class="muted small tab">{{ pct(progress) }}</span>
            </div>
            <ProgressBar :value="progress" :label="kt('uploadTotal')" />
            <span class="muted small tab-num">{{ totals }}</span>
        </div>
        <div
            v-if="
                (onPauseAll && counts.going) ||
                (onResumeAll && counts.paused) ||
                (onRetryFailed && counts.failed) ||
                (onChooseFiles && counts.needsFile)
            "
            class="acts"
        >
            <button v-if="onPauseAll && counts.going" type="button" class="btn btn-tonal st" @click="onPauseAll()">
                <Icon name="pause" :size="18" /> {{ kt('uploadPauseAll') }}
            </button>
            <button
                v-else-if="onResumeAll && counts.paused"
                type="button"
                class="btn btn-filled st"
                @click="onResumeAll()"
            >
                <Icon name="play" :size="18" /> {{ kt('uploadResumeAll') }}
            </button>
            <button
                v-if="onRetryFailed && counts.failed"
                type="button"
                class="btn btn-tonal st"
                @click="onRetryFailed()"
            >
                <Icon name="reset" :size="18" /> {{ kt('uploadRetryFailed') }}
            </button>
            <button
                v-if="onChooseFiles && counts.needsFile"
                type="button"
                class="btn btn-tonal st"
                @click="onChooseFiles()"
            >
                <Icon name="fileAgain" :size="18" /> {{ kt('uploadChooseFiles') }}
            </button>
        </div>
        <TransitionGroup
            tag="ul"
            class="rows"
            :aria-live="summary ? undefined : 'polite'"
            :css="false"
            @enter="foldHooks.onEnter"
            @leave="foldHooks.onLeave"
        >
            <li v-for="j in rows" :key="j.key" class="job">
                <span class="kind" :class="j.status">
                    <Icon :name="iconOf(j)" :size="20" :filled="j.status === 'done'" />
                </span>
                <span class="body">
                    <span class="ellipsis name">{{ j.name }}</span>
                    <span class="small muted ellipsis" :class="{ err: j.status === 'failed' }">{{ lineOf(j) }}</span>
                    <ProgressBar
                        v-if="barOf(j) !== false"
                        :value="barValue(j)"
                        :label="kt('uploadProgressOf', j.name)"
                    />
                </span>
                <button
                    v-if="onRetry && j.status === 'failed'"
                    v-tip="kt('uploadRetry')"
                    type="button"
                    class="icon-btn st"
                    :aria-label="kt('uploadRetry')"
                    @click="onRetry(j)"
                >
                    <Icon name="reset" :size="20" />
                </button>
                <button
                    v-if="onChooseFile && j.status === 'needsFile'"
                    v-tip="kt('uploadChooseFile')"
                    type="button"
                    class="icon-btn st"
                    :aria-label="kt('uploadChooseFile')"
                    @click="onChooseFile(j)"
                >
                    <Icon name="fileAgain" :size="20" />
                </button>
                <button
                    v-if="onCancel && j.status !== 'done'"
                    v-tip="cancelWord(j)"
                    type="button"
                    class="icon-btn st"
                    :aria-label="cancelWord(j)"
                    @click="onCancel(j)"
                >
                    <Icon name="close" :size="20" />
                </button>
            </li>
        </TransitionGroup>
    </div>
</template>

<style scoped>
.uq {
    display: flex;
    flex-direction: column;
    gap: 16px;
}
.sum {
    display: flex;
    flex-direction: column;
    gap: 8px;
}
.sum-line {
    display: flex;
    align-items: baseline;
    gap: 12px;
}
.t {
    font-size: 16px;
    font-weight: 500;
}
.tab {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
}
.tab-num {
    font-variant-numeric: tabular-nums;
}
.acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}
.rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
}
.job {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 6px;
    border-top: 1px solid var(--sch);
}
.job:first-child {
    border-top: none;
}
/* The file's tile: its kind while it goes up, the outcome once done or failed */
.kind {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--sch);
    color: var(--on-sv);
}
.kind.done {
    background: var(--pc);
    color: var(--on-pc);
}
.kind.failed {
    background: var(--ec);
    color: var(--on-ec);
}
.kind.needsFile {
    background: var(--tc);
    color: var(--on-tc);
}
.body {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 4px;
    min-width: 0;
}
.name {
    font-weight: 500;
}
.err {
    color: var(--error);
    white-space: normal;
}
</style>
