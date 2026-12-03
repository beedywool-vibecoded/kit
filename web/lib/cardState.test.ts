// Run with: node --test lib/cardState.test.ts
/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadOpen, saveOpen } from './cardState.ts';

function memory() {
    const m = new Map<string, string>();
    return {
        m,
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, v),
        removeItem: (k: string) => void m.delete(k),
    };
}

test('a card is open until it is closed, per id', () => {
    const s = memory();
    assert.equal(loadOpen('history', s), true);
    saveOpen('history', false, s);
    assert.equal(loadOpen('history', s), false);
    assert.equal(loadOpen('tasks', s), true);
    saveOpen('history', true, s);
    assert.equal(loadOpen('history', s), true);
    // Open is the default: nothing left behind
    assert.equal(s.m.size, 0);
});

test('storage that throws or is missing keeps cards open', () => {
    const fail = () => {
        throw new Error('denied');
    };
    const bad = { getItem: fail, setItem: fail, removeItem: fail };
    assert.equal(loadOpen('notes', bad), true);
    assert.doesNotThrow(() => saveOpen('notes', false, bad));
    assert.equal(loadOpen('notes', null), true);
    assert.doesNotThrow(() => saveOpen('notes', false, null));
    // No localStorage at all (node)
    assert.equal(loadOpen('notes'), true);
    assert.doesNotThrow(() => saveOpen('notes', false));
});

test('a card folded by default: folded until opened, then remembered open', () => {
    const m = new Map<string, string>();
    const s = {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, v),
        removeItem: (k: string) => void m.delete(k),
    };
    assert.equal(loadOpen('recent', s, false), false);
    saveOpen('recent', true, s, false);
    assert.equal(loadOpen('recent', s, false), true);
    saveOpen('recent', false, s, false);
    assert.equal(loadOpen('recent', s, false), false);
    assert.equal(m.size, 0);
});
