import { promises as fs } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { seedState, applyOneTimeReset, type State } from "./core";

/**
 * Storage:
 * - Production (Vercel): set DATABASE_URL to a Postgres database
 *   (Neon, Supabase, or Vercel Postgres all work). One table is
 *   created automatically: meal_manager_state.
 * - Local testing only: without DATABASE_URL, data is kept in
 *   data/local-db.json on this computer. Never use the file on
 *   Vercel — its disk does not keep files between visits.
 */

let pool: Pool | null = null;
function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("localhost") ? undefined : { rejectUnauthorized: false },
      max: 3,
    });
  }
  return pool;
}

/* Creating the table on every request costs a round trip inside the
   locked transaction; once per server process is enough. */
let tableReady: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = getPool()
      .query("CREATE TABLE IF NOT EXISTS meal_manager_state (id INT PRIMARY KEY, data JSONB NOT NULL)")
      .then(() => undefined)
      .catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

const LOCAL_FILE = path.join(process.cwd(), "data", "local-db.json");

/* Local file writes must never overlap: two people saving at the
   same time used to truncate the file mid-write, the next read
   failed to parse, and the app reseeded — wiping everything.
   Writes queue one at a time (like the Postgres row lock), each
   save is atomic (temp file + rename), and a file that exists but
   cannot be parsed is an error, never a silent reseed. */
let localQueue: Promise<unknown> = Promise.resolve();
function queueLocal<T>(fn: () => Promise<T>): Promise<T> {
  const run = localQueue.then(fn, fn);
  localQueue = run.catch(() => {});
  return run;
}

async function readLocalFile(): Promise<State | null> {
  try {
    return JSON.parse(await fs.readFile(LOCAL_FILE, "utf8")) as State;
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw e;
  }
}
async function saveLocal(state: State): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  const tmp = `${LOCAL_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state));
  await fs.rename(tmp, LOCAL_FILE);
}
async function loadLocalLocked(): Promise<State> {
  const state = await readLocalFile();
  if (!state) {
    const s = seedState();
    await saveLocal(s);
    return s;
  }
  // One-time fresh-start reset: clear records once, then save the marker
  // so later loads never clear new records.
  if (applyOneTimeReset(state)) await saveLocal(state);
  return state;
}

/**
 * Read the full state (creates seed data on first run).
 * Reads do NOT take the row lock: a plain SELECT sees the last
 * committed state, so many people reading at once never queue
 * behind one person's write. Only the first run (no row yet) and
 * the one-time fresh-start reset use the locked path, so the reset
 * still runs and is saved exactly once.
 */
export async function loadState(): Promise<State> {
  if (!process.env.DATABASE_URL) {
    const state = await readLocalFile();
    if (state && !applyOneTimeReset(state)) return state;
    return queueLocal(loadLocalLocked);
  }
  await ensureTable();
  const r = await getPool().query("SELECT data FROM meal_manager_state WHERE id = 1");
  if (r.rows.length) {
    const state = r.rows[0].data as State;
    if (!applyOneTimeReset(state)) return state;
  }
  return mutate((state) => state);
}

/** Run a change safely: load, change, save — locked so two people cannot clash. */
export async function mutate<T>(fn: (state: State) => T): Promise<T> {
  if (!process.env.DATABASE_URL) {
    return queueLocal(async () => {
      const state = await loadLocalLocked();
      const out = fn(state);
      await saveLocal(state);
      return out;
    });
  }
  await ensureTable();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    let r = await client.query("SELECT data FROM meal_manager_state WHERE id = 1 FOR UPDATE");
    if (!r.rows.length) {
      await client.query(
        "INSERT INTO meal_manager_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO NOTHING",
        [JSON.stringify(seedState())],
      );
      r = await client.query("SELECT data FROM meal_manager_state WHERE id = 1 FOR UPDATE");
    }
    const state = r.rows[0].data as State;
    // If the first request after deploy is a write, reset before the
    // action runs; the epoch marker is saved with the same transaction.
    applyOneTimeReset(state);
    const out = fn(state);
    await client.query("UPDATE meal_manager_state SET data = $1 WHERE id = 1", [JSON.stringify(state)]);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
