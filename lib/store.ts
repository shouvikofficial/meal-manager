import { promises as fs } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { seedState, type State } from "./core";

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

const LOCAL_FILE = path.join(process.cwd(), "data", "local-db.json");

async function loadLocal(): Promise<State> {
  try {
    return JSON.parse(await fs.readFile(LOCAL_FILE, "utf8")) as State;
  } catch {
    const s = seedState();
    await saveLocal(s);
    return s;
  }
}
async function saveLocal(state: State): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, JSON.stringify(state, null, 2));
}

/** Read the full state (creates seed data on first run). */
export async function loadState(): Promise<State> {
  if (!process.env.DATABASE_URL) return loadLocal();
  const client = await getPool().connect();
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS meal_manager_state (id INT PRIMARY KEY, data JSONB NOT NULL)",
    );
    const r = await client.query("SELECT data FROM meal_manager_state WHERE id = 1");
    if (r.rows.length) return r.rows[0].data as State;
    const s = seedState();
    await client.query(
      "INSERT INTO meal_manager_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO NOTHING",
      [JSON.stringify(s)],
    );
    const r2 = await client.query("SELECT data FROM meal_manager_state WHERE id = 1");
    return r2.rows[0].data as State;
  } finally {
    client.release();
  }
}

/** Run a change safely: load, change, save — locked so two people cannot clash. */
export async function mutate<T>(fn: (state: State) => T): Promise<T> {
  if (!process.env.DATABASE_URL) {
    const state = await loadLocal();
    const out = fn(state);
    await saveLocal(state);
    return out;
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "CREATE TABLE IF NOT EXISTS meal_manager_state (id INT PRIMARY KEY, data JSONB NOT NULL)",
    );
    let r = await client.query("SELECT data FROM meal_manager_state WHERE id = 1 FOR UPDATE");
    if (!r.rows.length) {
      await client.query(
        "INSERT INTO meal_manager_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO NOTHING",
        [JSON.stringify(seedState())],
      );
      r = await client.query("SELECT data FROM meal_manager_state WHERE id = 1 FOR UPDATE");
    }
    const state = r.rows[0].data as State;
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
