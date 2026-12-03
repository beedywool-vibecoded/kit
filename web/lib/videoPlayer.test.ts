import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    bufferedEnd,
    bufferedFraction,
    formatTime,
    fractionAt,
    keyAction,
    levelChoices,
    levelLabel,
    parsePrefs,
    speedLabel,
    tapSide,
    timeText,
} from './videoPlayer.ts';

describe('player times', () => {
    it('formats minutes and hours', () => {
        assert.equal(formatTime(0), '0:00');
        assert.equal(formatTime(83.9), '1:23');
        assert.equal(formatTime(605), '10:05');
        assert.equal(formatTime(3723), '1:02:03');
    });
    it('adds the hour when the video has one', () => {
        assert.equal(formatTime(83, 4000), '0:01:23');
    });
    it('never shows a bad number', () => {
        assert.equal(formatTime(NaN), '0:00');
        assert.equal(formatTime(-4), '0:00');
        assert.equal(formatTime(Infinity), '0:00');
    });
    it('speaks the value as "of"', () => {
        assert.equal(timeText(83, 605), '1:23 of 10:05');
        assert.equal(timeText(83, NaN), '1:23');
        assert.equal(timeText(83, Infinity), '1:23');
        assert.equal(
            timeText(83, 605, (d) => `sur ${d}`),
            '1:23 sur 10:05'
        );
    });
});

describe('player keys', () => {
    it('maps the YouTube keys', () => {
        assert.deepEqual(keyAction({ key: ' ' }), { do: 'toggle' });
        assert.deepEqual(keyAction({ key: 'K' }), { do: 'toggle' });
        assert.deepEqual(keyAction({ key: 'j' }), { do: 'seek', by: -10 });
        assert.deepEqual(keyAction({ key: 'l' }), { do: 'seek', by: 10 });
        assert.deepEqual(keyAction({ key: 'ArrowLeft' }), { do: 'seek', by: -5 });
        assert.deepEqual(keyAction({ key: 'ArrowRight' }), { do: 'seek', by: 5 });
        assert.deepEqual(keyAction({ key: 'ArrowUp' }), { do: 'volume', by: 0.05 });
        assert.deepEqual(keyAction({ key: 'ArrowDown' }), { do: 'volume', by: -0.05 });
        assert.deepEqual(keyAction({ key: 'm' }), { do: 'mute' });
        assert.deepEqual(keyAction({ key: 'f' }), { do: 'fullscreen' });
    });
    it('jumps to a tenth with the digits', () => {
        assert.deepEqual(keyAction({ key: '0' }), { do: 'to', fraction: 0 });
        assert.deepEqual(keyAction({ key: '7' }), { do: 'to', fraction: 0.7 });
        assert.deepEqual(keyAction({ key: 'End' }), { do: 'to', fraction: 1 });
    });
    it('leaves shortcuts and other keys alone', () => {
        assert.equal(keyAction({ key: 'f', ctrlKey: true }), null);
        assert.equal(keyAction({ key: 'k', metaKey: true }), null);
        assert.equal(keyAction({ key: 'Tab' }), null);
        assert.equal(keyAction({ key: 'x' }), null);
        assert.equal(keyAction({ key: 'Escape' }), null);
    });
});

describe('player buffer', () => {
    const r = [
        [0, 12],
        [12.1, 20],
        [40, 55],
    ] as const;
    it('follows the range around the time, across tiny gaps', () => {
        assert.equal(bufferedEnd(r, 5), 20);
        assert.equal(bufferedEnd(r, 45), 55);
    });
    it('is the time itself where nothing is loaded', () => {
        assert.equal(bufferedEnd(r, 30), 30);
        assert.equal(bufferedEnd([], 3), 3);
    });
    it('counts a seek landing just before its range', () => {
        assert.equal(bufferedEnd(r, 39.9), 55);
    });
    it('gives a share of the duration', () => {
        assert.equal(bufferedFraction(r, 5, 100), 0.2);
        assert.equal(bufferedFraction(r, 5, NaN), 0);
        assert.equal(bufferedFraction([[0, 200]], 5, 100), 1);
    });
});

describe('player slider and taps', () => {
    it('reads the value from the pointer, clamped', () => {
        assert.equal(fractionAt(150, 100, 200), 0.25);
        assert.equal(fractionAt(50, 100, 200), 0);
        assert.equal(fractionAt(400, 100, 200), 1);
        assert.equal(fractionAt(150, 100, 0), 0);
    });
    it('splits a double tap in thirds', () => {
        assert.equal(tapSide(10, 0, 300), 'back');
        assert.equal(tapSide(150, 0, 300), 'middle');
        assert.equal(tapSide(290, 0, 300), 'forward');
    });
});

describe('player labels and prefs', () => {
    it('names speeds and levels', () => {
        assert.equal(speedLabel(1), 'Normal');
        assert.equal(speedLabel(1.5), '1.5×');
        assert.equal(speedLabel(1, 'Normale'), 'Normale');
        assert.equal(levelLabel({ height: 720 }), '720p');
        assert.equal(levelLabel({ bitrate: 800_000 }), '800 kb/s');
    });
    it('keeps only sane values', () => {
        assert.deepEqual(parsePrefs(null), { volume: 1, muted: false });
        assert.deepEqual(parsePrefs('{"volume":0.4,"muted":true}'), { volume: 0.4, muted: true });
        assert.deepEqual(parsePrefs('{"volume":7,"muted":"yes"}'), { volume: 1, muted: false });
        assert.deepEqual(parsePrefs('not json'), { volume: 1, muted: false });
    });
});

describe('quality levels', () => {
    it('lists them highest first, with their index', () => {
        assert.deepEqual(levelChoices([{ height: 480 }, { height: 1080 }, { height: 720 }]), [
            { i: 1, label: '1080p' },
            { i: 2, label: '720p' },
            { i: 0, label: '480p' },
        ]);
    });
    it('shows no menu when every level reads the same, or there is one', () => {
        assert.deepEqual(
            levelChoices([
                { height: 720, bitrate: 1e6 },
                { height: 720, bitrate: 2e6 },
            ]),
            []
        );
        assert.deepEqual(levelChoices([{ height: 720 }]), []);
        assert.deepEqual(levelChoices([]), []);
    });
    it('names a level without a height by its bitrate, else with the word given', () => {
        assert.deepEqual(
            levelChoices([{ bitrate: 800_000 }, {}], 'Inconnue').map((l) => l.label),
            ['800 kb/s', 'Inconnue']
        );
    });
});
