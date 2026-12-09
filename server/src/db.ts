// Embedded SQLite (node:sqlite, built into Node 24: no native dependency). One file in DATA_DIR, named
// after the app (`<appId>.db`, or DB_FILE). Each module creates its own tables next to the code that
// uses them (CREATE TABLE IF NOT EXISTS); a change to an existing table is a small migration right
// after it (addColumns). The file opens on first use, after the app's defineApp() named it.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { app } from './config.ts';

/** Where the app keeps its files: DATA_DIR, else server/data next to the app's src. */
export const dataDir = () => process.env.DATA_DIR ?? join(process.cwd(), 'data');

let opened: DatabaseSync | null = null;

function open(): DatabaseSync {
    if (opened) return opened;
    const dir = dataDir();
    mkdirSync(dir, { recursive: true });
    opened = new DatabaseSync(process.env.DB_FILE ?? join(dir, `${app().appId}.db`));
    opened.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    opened.exec(`
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  agent TEXT,
  user_sub TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);
    return opened;
}

/** The app's database (opened on first use). */
export const db = new Proxy({} as DatabaseSync, {
    get(_t, prop) {
        const d = open();
        const v = Reflect.get(d, prop, d) as unknown;
        return typeof v === 'function' ? v.bind(d) : v;
    },
});

/** Adds the columns a table made by an older version lacks (`defs`: name -> SQL type and default). */
export function addColumns(table: string, defs: Record<string, string>) {
    const have = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
    for (const [name, def] of Object.entries(defs))
        if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}

/** Per-account settings: key "sub:name". */
export function getSetting<T>(key: string, def: T, owner: string): T {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`${owner}:${key}`) as
        | { value: string }
        | undefined;
    return row ? (JSON.parse(row.value) as T) : def;
}

export function setSetting(key: string, value: unknown, owner: string) {
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
        `${owner}:${key}`,
        JSON.stringify(value)
    );
}

export function purgeExpired() {
    db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
}
