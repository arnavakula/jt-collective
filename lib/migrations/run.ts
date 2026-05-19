import fs from 'node:fs';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { getPool } from '../db';

loadEnv({ path: '.env.local' });

async function main() {
  const migrationsDir = path.join(process.cwd(), 'lib', 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const pool = getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const filename of files) {
    const { rows } = await pool.query(
      'SELECT 1 FROM schema_migrations WHERE filename = $1',
      [filename]
    );
    if (rows.length > 0) {
      console.log(`[migrations] skip ${filename} (already applied)`);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
    console.log(`[migrations] applying ${filename}`);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
      await client.query('COMMIT');
      console.log(`[migrations] applied ${filename}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`[migrations] failed ${filename}`, err);
      throw err;
    } finally {
      client.release();
    }
  }

  await pool.end();
  console.log('[migrations] done');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
