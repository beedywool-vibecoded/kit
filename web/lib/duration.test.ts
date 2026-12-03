// Run with: node --test lib/duration.test.ts  (Node 24 strips the TS types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hoursLabel, minutesLabel } from './duration.ts';

test('durations read to the second', () => {
    assert.equal(minutesLabel(90), '1h 30m');
    assert.equal(minutesLabel(90.25), '1h 30m 15s');
    assert.equal(minutesLabel(0.5), '30s');
    assert.equal(minutesLabel(0), '0m');
    assert.equal(minutesLabel(1440 + 1 / 60), '1d 1s');
    assert.equal(hoursLabel(48), '2d');
    assert.equal(hoursLabel(1.5), '1h 30m');
});

test("an app's own units (kitText), French here", async () => {
    const { setKitText } = await import('./kitText.ts');
    setKitText({
        unitDays: (n = '') => `${n} j`,
        unitHours: (n = '') => `${n} h`,
        unitMinutes: (n = '') => `${n} min`,
        unitSeconds: (n = '') => `${n} s`,
        hoursMinutes: (a = '') => a.replace(':', ' h '),
    });
    assert.equal(minutesLabel(90), '1 h 30');
    assert.equal(minutesLabel(65), '1 h 05');
    assert.equal(minutesLabel(1440 + 1 / 60), '1 j 1 s');
    assert.equal(hoursLabel(48), '2 j');
});
