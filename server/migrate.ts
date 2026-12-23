import { readdir, readFile } from 'node:fs/promises'
import { pool, tx } from './core.ts'

export async function migrate() {
  const dir = new URL('../db/migrations/', import.meta.url)
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())')
  for (const f of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    await tx(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(7001)')
      if ((await db.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f])).rowCount) return
      await db.query(await readFile(new URL(f, dir), 'utf8'))
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f])
      console.log('applied', f)
    })
  }
}
if (import.meta.main ?? process.argv[1]?.endsWith('migrate.ts')) {
  await migrate()
  await pool.end()
}
