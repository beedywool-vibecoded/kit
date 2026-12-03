import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    afterError,
    applyChoice,
    bytes,
    chunk,
    duplicateKeys,
    duplicateTitle,
    fileBack,
    fileKind,
    jobFraction,
    jobLine,
    matchFile,
    pauseJob,
    pieces,
    pushRecent,
    queueBytes,
    queueCounts,
    queueProgress,
    queueTitle,
    restoreJob,
    resumeJob,
    retryDelay,
    retryJob,
    sortJobs,
    type JobState,
    type JobStatus,
} from './uploadQueue.ts';

interface Job extends JobState {
    key: number;
    name: string;
    lastModified: number;
    uploadId: number | null;
    tries: number;
    restarts: number;
    resync: boolean;
}
const job = (over: Partial<Job> = {}): Job => ({
    key: 1,
    name: 'a.jpg',
    lastModified: 5,
    size: 100,
    status: 'waiting',
    sent: 0,
    confirmed: 0,
    error: '',
    uploadId: null,
    tries: 0,
    restarts: 0,
    resync: false,
    ...over,
});
const MB = 1024 * 1024;

describe('pieces and kinds', () => {
    it('cuts a file in 8 MiB pieces', () => {
        assert.deepEqual(pieces(0), []);
        assert.deepEqual(pieces(20 * MB), [
            { offset: 0, length: 8 * MB },
            { offset: 8 * MB, length: 8 * MB },
            { offset: 16 * MB, length: 4 * MB },
        ]);
        assert.deepEqual(pieces(10, 4), [
            { offset: 0, length: 4 },
            { offset: 4, length: 4 },
            { offset: 8, length: 2 },
        ]);
    });
    it('tells the kind from the type', () => {
        assert.equal(fileKind('video/mp4'), 'video');
        assert.equal(fileKind('image/jpeg'), 'image');
        assert.equal(fileKind('audio/ogg'), 'audio');
        assert.equal(fileKind(''), 'file');
    });
});

describe('states', () => {
    it('sorts failures first, done last, then by key', () => {
        const order: JobStatus[] = ['done', 'waiting', 'sending', 'failed', 'paused', 'needsFile', 'saving'];
        const sorted = sortJobs(order.map((status, key) => ({ key, status })));
        assert.deepEqual(
            sorted.map((j) => j.status),
            ['failed', 'needsFile', 'sending', 'saving', 'waiting', 'paused', 'done']
        );
        assert.deepEqual(
            sortJobs([
                { key: 3, status: 'waiting' as const },
                { key: 1, status: 'waiting' as const },
            ]).map((j) => j.key),
            [1, 3]
        );
    });
    it('pauses, resumes and retries', () => {
        const j = job({ status: 'sending', sent: 60, confirmed: 40 });
        assert.ok(pauseJob(j));
        assert.equal(j.status, 'paused');
        assert.equal(j.sent, 40);
        assert.ok(!pauseJob(j));
        assert.ok(resumeJob(j));
        assert.equal(j.status, 'waiting');
        assert.ok(!resumeJob(j));
        assert.ok(pauseJob(job({ status: 'saving' })));
        assert.ok(!pauseJob(job({ status: 'done' })));
        assert.ok(!pauseJob(job({ status: 'failed' })));

        const f = job({ status: 'failed', error: 'x', tries: 3, sent: 70, confirmed: 50 });
        assert.ok(retryJob(f));
        assert.deepEqual([f.status, f.error, f.tries, f.sent], ['waiting', '', 0, 50]);
        assert.ok(!retryJob(f));
    });
    it('retries a simple job (no tries kept)', () => {
        const f = { status: 'failed' as JobStatus, size: 10, sent: 4, confirmed: 2, error: 'x' };
        assert.ok(retryJob(f));
        assert.deepEqual(f, { status: 'waiting', size: 10, sent: 2, confirmed: 2, error: '' });
    });
    it('comes back after a reload', () => {
        assert.equal(restoreJob(job({ status: 'done' }), true), null);
        const s = restoreJob(job({ status: 'sending', uploadId: 4, sent: 90, confirmed: 64 }), true)!;
        assert.deepEqual([s.status, s.sent, s.resync], ['waiting', 64, true]);
        assert.equal(restoreJob(job({ status: 'paused' }), true)!.status, 'paused');
        assert.equal(restoreJob(job({ status: 'failed' }), true)!.status, 'failed');
        assert.equal(restoreJob(job({ status: 'checking' }), true)!.status, 'waiting');
        const gone = restoreJob(job({ status: 'sending', uploadId: 4 }), false)!;
        assert.equal(gone.status, 'needsFile');
        assert.ok(fileBack(gone));
        assert.deepEqual([gone.status, gone.resync], ['waiting', true]);
        assert.ok(!fileBack(gone));
    });
    it('finds the file chosen again', () => {
        const a = job({ key: 1, status: 'needsFile', name: 'a.jpg', size: 100, lastModified: 5 });
        const b = job({ key: 2, status: 'needsFile', name: 'b.jpg', size: 200, lastModified: 6 });
        const c = job({ key: 3, status: 'sending', name: 'c.jpg', size: 300, lastModified: 7 });
        const jobs = [a, b, c];
        assert.equal(matchFile(jobs, { name: 'b.jpg', size: 200, lastModified: 6 }), b);
        assert.equal(matchFile(jobs, { name: 'other.jpg', size: 100, lastModified: 1 }, a), a);
        assert.equal(matchFile(jobs, { name: 'other.jpg', size: 100, lastModified: 1 }, b), null);
        assert.equal(matchFile(jobs, { name: 'a.jpg', size: 100, lastModified: 99 }), a);
        assert.equal(matchFile(jobs, { name: 'c.jpg', size: 300, lastModified: 7 }), null);
    });
});

describe('errors', () => {
    it('starts over, holds offline, retries the network, then fails', () => {
        const lost = job({ status: 'sending', uploadId: 9, confirmed: 30 });
        assert.equal(afterError(lost, { message: 'gone', status: 404, code: 'upload_missing' }, true), 'retry');
        assert.deepEqual([lost.uploadId, lost.confirmed, lost.restarts, lost.status], [null, 0, 1, 'waiting']);
        afterError(lost, { message: 'gone', status: 409, code: 'upload_offset' }, true);
        assert.equal(afterError(lost, { message: 'gone', status: 409, code: 'upload_offset' }, true), 'failed');
        assert.equal(lost.error, 'gone');

        const off = job({ status: 'sending', sent: 80, confirmed: 64 });
        assert.equal(afterError(off, { message: 'You are offline.', status: 0 }, false), 'hold');
        assert.deepEqual([off.status, off.sent, off.error], ['waiting', 64, '']);

        const net = job({ status: 'sending' });
        for (let i = 0; i < 3; i++)
            assert.equal(afterError(net, { message: 'Server unreachable.', status: 0 }, true), 'retry');
        assert.equal(afterError(net, { message: 'Server unreachable.', status: 0 }, true), 'failed');

        const refused = job({ status: 'sending' });
        assert.equal(
            afterError(refused, { message: 'Connect a storage.', status: 409, code: 'no_storage' }, true),
            'failed'
        );
        assert.equal(refused.error, 'Connect a storage.');
    });
    it('follows the policy given', () => {
        const j = job({ status: 'sending' });
        assert.equal(afterError(j, { message: 'down', status: 503 }, true, { tries: 0 }), 'failed');
        const k = job({ status: 'sending', uploadId: 2 });
        assert.equal(
            afterError(k, { message: 'gone', status: 410, code: 'session_lost' }, true, {
                restartCodes: ['session_lost'],
            }),
            'retry'
        );
        assert.equal(k.uploadId, null);
    });
    it('works on a job without retry counters', () => {
        const j = { status: 'sending' as JobStatus, size: 10, sent: 5, confirmed: 2, error: '' };
        assert.equal(afterError(j, { message: 'x', status: 0 }, true), 'retry');
        assert.equal((j as JobState).tries, 1);
    });
    it('waits longer each time', () => {
        assert.deepEqual([0, 1, 2, 3, 9].map(retryDelay), [0, 2000, 5000, 15000, 15000]);
    });
});

describe('duplicates', () => {
    it('finds what the server knows and what comes twice', () => {
        assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
        const keys = duplicateKeys(
            [
                { key: 1, hash: 'aa' },
                { key: 2, hash: 'bb' },
                { key: 3, hash: 'aa' },
                { key: 4, hash: null },
                { key: 5, hash: 'cc' },
            ],
            { bb: 40 }
        );
        assert.deepEqual([...keys].sort(), [2, 3]);
        assert.equal(duplicateTitle(12), '12 already there');
    });
    it('skips or keeps a batch', () => {
        const jobs = [
            { key: 1, status: 'duplicate' as JobStatus, batch: 1 },
            { key: 2, status: 'waiting' as JobStatus, batch: 1 },
            { key: 3, status: 'duplicate' as JobStatus, batch: 2 },
        ];
        assert.deepEqual(applyChoice(jobs, 1, 'skip'), [1]);
        assert.deepEqual(applyChoice(jobs, 1, 'keep'), []);
        assert.equal(jobs[0]!.status, 'waiting');
        assert.equal(jobs[2]!.status, 'duplicate');
    });
    it('keeps the last used first', () => {
        assert.deepEqual(pushRecent([4, 1, 3], 3), [3, 4, 1]);
        assert.deepEqual(pushRecent([1, 2, 3], 9, 3), [9, 1, 2]);
    });
});

describe('lines and titles', () => {
    it('writes sizes like Drive', () => {
        assert.equal(bytes(0), '0 B');
        assert.equal(bytes(1536), '1.5 KB');
        assert.equal(bytes(12 * MB), '12 MB');
    });
    it('says what each file is doing', () => {
        assert.equal(jobLine(job({ status: 'failed', error: 'Too big.' })), 'Too big.');
        assert.equal(jobLine(job({ status: 'waiting', size: 2048 })), 'Waiting, 2 KB');
        assert.equal(jobLine(job({ status: 'waiting' }), { online: false }), 'Waits for the connection');
        assert.equal(jobLine(job({ status: 'sending', sent: 1024, size: 4096 })), '1 KB of 4 KB');
        assert.equal(jobLine(job({ status: 'paused', sent: 1024, size: 4096 })), 'Paused, 1 KB of 4 KB');
        assert.equal(jobLine(job({ status: 'saving', sent: 1024, size: 4096 })), 'Saving, 1 KB of 4 KB');
        assert.equal(jobLine(job({ status: 'preparing' })), 'Making the thumbnail');
        assert.equal(jobLine(job({ status: 'checking' })), 'Checking');
        assert.equal(jobLine(job({ status: 'duplicate' })), 'Already there');
        assert.equal(jobLine(job({ status: 'needsFile' })), 'Needs the file');
        assert.equal(jobLine(job({ status: 'done', size: 2048 })), '2 KB');
    });
    it("takes the app's own line first", () => {
        const own = (j: Job) => (j.status === 'done' ? `${bytes(j.size)}, encrypted on Telegram` : null);
        assert.equal(jobLine(job({ status: 'done', size: 2048 }), { own }), '2 KB, encrypted on Telegram');
        assert.equal(jobLine(job({ status: 'checking' }), { own }), 'Checking');
    });
    it('titles the queue', () => {
        const q = (...s: JobStatus[]) => s.map((status) => job({ status }));
        assert.equal(queueTitle(q('sending', 'waiting', 'done')), 'Adding 2 files');
        assert.equal(queueTitle(q('paused', 'paused', 'done')), '2 files paused');
        assert.equal(queueTitle(q('failed', 'needsFile', 'done')), '2 files not added');
        assert.equal(queueTitle(q('done')), '1 file added');
        const photos = (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`;
        assert.equal(queueTitle(q('sending'), { count: photos }), 'Adding 1 photo');
        assert.equal(queueTitle(q('sending'), { own: () => 'Sending 1 file to Drive' }), 'Sending 1 file to Drive');
    });
    it('counts and measures the queue', () => {
        const jobs = [
            job({ status: 'done', size: 100 }),
            job({ status: 'sending', size: 100, sent: 50 }),
            job({ status: 'paused', size: 200, sent: 300 }),
            job({ status: 'failed' }),
        ];
        assert.deepEqual(queueCounts(jobs), { going: 1, paused: 1, failed: 1, needsFile: 0, done: 1 });
        assert.deepEqual(queueBytes(jobs.slice(0, 3)), { sent: 350, size: 400 });
        assert.equal(queueProgress(jobs.slice(0, 3)), 350 / 400);
        assert.equal(queueProgress([]), 0);
        assert.equal(jobFraction(job({ status: 'sending', size: 200, sent: 50 })), 0.25);
        assert.equal(jobFraction(job({ status: 'done', sent: 0 })), 1);
        assert.equal(jobFraction(job({ status: 'sending', size: 0 })), 0);
    });
});
