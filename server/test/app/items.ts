// Example resource: a short list per account (title, done). Shows the conventions to follow:
// one Router per resource, input checked here with clear messages, errors thrown with a status
// (the error handler in index.ts answers { detail }), the owner always taken from the session.
// Replace it with the app's own data.
import { Router } from 'express';
import { db, fail } from '../../src/index.ts';

let ready = false;
function tables() {
    if (ready) return;
    ready = true;
    db.exec(`
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_owner ON items(owner);
`);
}

export interface Item {
    id: number;
    title: string;
    done: boolean;
    created: number;
}

const MAX_ITEMS = 500;

function title(v: unknown): string {
    const t = typeof v === 'string' ? v.trim() : '';
    if (!t) throw fail(400, 'Give it a title.');
    if (t.length > 120) throw fail(400, 'Keep the title under 120 characters.');
    return t;
}

const list = (owner: string): Item[] =>
    (
        db
            .prepare('SELECT id, title, done, created FROM items WHERE owner = ? ORDER BY done, created DESC')
            .all(owner) as { id: number; title: string; done: number; created: number }[]
    ).map((r) => ({ ...r, done: Boolean(r.done) }));

export const items = Router();

items.use((_req, _res, next) => (tables(), next()));

items.get('/', (req, res) => {
    res.json({ items: list(req.user!.sub) });
});

items.post('/', (req, res) => {
    const owner = req.user!.sub;
    const n = (db.prepare('SELECT COUNT(*) AS n FROM items WHERE owner = ?').get(owner) as { n: number }).n;
    if (n >= MAX_ITEMS) throw fail(409, `${MAX_ITEMS} items at most. Remove some first.`);
    db.prepare('INSERT INTO items (owner, title, created) VALUES (?, ?, ?)').run(
        owner,
        title(req.body?.title),
        Date.now()
    );
    res.json({ items: list(owner) });
});

items.patch('/:id', (req, res) => {
    const owner = req.user!.sub;
    const id = Number(req.params.id);
    const row = db.prepare('SELECT id FROM items WHERE id = ? AND owner = ?').get(id, owner);
    if (!row) throw fail(404, 'This item no longer exists.');
    if (req.body?.title !== undefined)
        db.prepare('UPDATE items SET title = ? WHERE id = ?').run(title(req.body.title), id);
    if (typeof req.body?.done === 'boolean')
        db.prepare('UPDATE items SET done = ? WHERE id = ?').run(req.body.done ? 1 : 0, id);
    res.json({ items: list(owner) });
});

items.delete('/:id', (req, res) => {
    const owner = req.user!.sub;
    db.prepare('DELETE FROM items WHERE id = ? AND owner = ?').run(Number(req.params.id), owner);
    res.json({ items: list(owner) });
});
