/**
 * Bulk-import CLI — loads a large state bulk-data file (or a smaller XLSX
 * top-up) into `leads`, against prod through the Cloud SQL Auth Proxy.
 *
 * It streams the file (see lib/import/stream.ts) into lib/import/bulk.ts's
 * `bulkImport`, which does the column mapping + upsert. Dry-run by default;
 * pass --commit to actually write (and to record a `batches` row).
 *
 * Run (dry-run preview):
 *   TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}' \
 *     npx ts-node --transpile-only -r tsconfig-paths/register \
 *     scripts/import-bulk.ts <file>
 *
 * Run (commit — writes to the DB behind DATABASE_URL):
 *   TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}' \
 *     npx ts-node --transpile-only -r tsconfig-paths/register \
 *     scripts/import-bulk.ts <file> --commit
 *
 * Flags:
 *   --commit            actually write (default: dry-run, no DB writes)
 *   --min-value=N       skip leads whose reported value is below N dollars
 *   --delimiter=,       CSV field delimiter — ',' (default), '\t' (tab), or '|'
 *   --batch-size=N      rows per DB batch (passed through to bulkImport)
 *   --label=CODE        batch_code for the batches row (default IMPORT-YYYYMMDD-XXXX)
 *
 * File type is chosen by extension: .csv/.txt/.tsv -> CSV stream,
 * .xlsx/.xls -> XLSX stream.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { bulkImport } from '../lib/import/bulk';
import { csvRecordStream, xlsxRecordStream } from '../lib/import/stream';
import { getPool } from '../lib/db';

loadEnv({ path: '.env.local' });

type CliOptions = {
  file: string;
  commit: boolean;
  minValue?: number;
  delimiter?: string;
  batchSize?: number;
  label: string;
};

/** Default batch code: IMPORT-YYYYMMDD-XXXX (random 4-char suffix for uniqueness). */
function defaultLabel(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `IMPORT-${date}-${suffix}`;
}

/** Turn an escaped delimiter flag ('\t') into the real character. */
function resolveDelimiter(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (raw === '\\t' || raw === 't' || raw === 'tab') return '\t';
  return raw;
}

function parseArgs(argv: string[]): CliOptions {
  let file: string | undefined;
  let commit = false;
  let minValue: number | undefined;
  let delimiter: string | undefined;
  let batchSize: number | undefined;
  let label: string | undefined;

  for (const arg of argv) {
    if (arg === '--commit') {
      commit = true;
    } else if (arg.startsWith('--min-value=')) {
      minValue = Number(arg.slice('--min-value='.length));
    } else if (arg.startsWith('--delimiter=')) {
      delimiter = resolveDelimiter(arg.slice('--delimiter='.length));
    } else if (arg.startsWith('--batch-size=')) {
      batchSize = Number(arg.slice('--batch-size='.length));
    } else if (arg.startsWith('--label=')) {
      label = arg.slice('--label='.length);
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (!file) {
      file = arg;
    }
  }

  if (!file) {
    throw new Error('Usage: import-bulk.ts <file> [--commit] [--min-value=N] [--delimiter=,] [--batch-size=N] [--label=CODE]');
  }
  if (minValue !== undefined && Number.isNaN(minValue)) {
    throw new Error('--min-value must be a number');
  }
  if (batchSize !== undefined && (Number.isNaN(batchSize) || batchSize <= 0)) {
    throw new Error('--batch-size must be a positive number');
  }

  return { file, commit, minValue, delimiter, batchSize, label: label ?? defaultLabel() };
}

/** Pick a stream adapter by file extension. */
function isXlsx(file: string): boolean {
  const ext = path.extname(file).toLowerCase();
  return ext === '.xlsx' || ext === '.xls';
}

/** Create a running `batches` row and return its id. Mirrors scraper/src/index.ts. */
async function createBatch(code: string): Promise<string> {
  const { rows } = await getPool().query<{ id: string }>(
    `INSERT INTO batches (batch_code, run_date, status, triggered_by)
     VALUES ($1, CURRENT_DATE, 'running', $2)
     RETURNING id`,
    [code, null]
  );
  return rows[0]!.id;
}

async function completeBatch(batchId: string, count: number): Promise<void> {
  await getPool().query(
    `UPDATE batches
        SET status = 'completed', record_count = $1, updated_at = NOW()
      WHERE id = $2`,
    [count, batchId]
  );
}

async function failBatch(batchId: string, message: string): Promise<void> {
  await getPool().query(
    `UPDATE batches
        SET status = 'failed', error_message = $1, updated_at = NOW()
      WHERE id = $2`,
    [message.slice(0, 2000), batchId]
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set (add it to .env.local or the environment).');
  }
  if (!fs.existsSync(opts.file)) {
    throw new Error(`File not found: ${opts.file}`);
  }

  const format = isXlsx(opts.file) ? 'xlsx' : 'csv';

  // Print the effective options so the operator can confirm before a commit run.
  console.log('[import] options:');
  console.log(`  file:       ${path.resolve(opts.file)}`);
  console.log(`  format:     ${format}`);
  console.log(`  mode:       ${opts.commit ? 'COMMIT (writing to DB)' : 'dry-run (no writes)'}`);
  console.log(`  min-value:  ${opts.minValue ?? '(none)'}`);
  console.log(`  delimiter:  ${format === 'csv' ? JSON.stringify(opts.delimiter ?? ',') : '(n/a)'}`);
  console.log(`  batch-size: ${opts.batchSize ?? '(default)'}`);
  console.log(`  label:      ${opts.commit ? opts.label : '(dry-run — no batch created)'}`);
  console.log('');

  // Build the record iterable from the chosen adapter.
  const records =
    format === 'xlsx'
      ? xlsxRecordStream(fs.readFileSync(opts.file))
      : csvRecordStream(fs.createReadStream(opts.file), { delimiter: opts.delimiter });

  // Only create a batch row on a real commit; dry-runs never touch the DB.
  let batchId: string | null = null;
  if (opts.commit) {
    batchId = await createBatch(opts.label);
    console.log(`[import] created batch ${batchId} (${opts.label})`);
  }

  const onProgress = (parsed: number) => {
    console.log(`[import] parsed ${parsed}...`);
  };

  try {
    const summary = await bulkImport(records, {
      dryRun: !opts.commit,
      batchId,
      minValue: opts.minValue,
      batchSize: opts.batchSize,
      onProgress,
    });

    if (batchId) {
      await completeBatch(batchId, summary.inserted + summary.updated);
    }

    // Final summary table.
    console.log('');
    console.log('[import] done.');
    console.log('  parsed:          ', summary.parsed);
    console.log('  inserted:        ', summary.inserted);
    console.log('  updated:         ', summary.updated);
    console.log('  skippedNoId:     ', summary.skippedNoId);
    console.log('  skippedNoOwner:  ', summary.skippedNoOwner);
    console.log('  skippedLowValue: ', summary.skippedLowValue);
    console.log('  errors:          ', summary.errors.length);
    if (summary.errors.length > 0) {
      console.log('');
      console.log('[import] first errors:');
      for (const e of summary.errors.slice(0, 20)) {
        console.log(`  row ${e.rowNumber}: ${e.message}`);
      }
      if (summary.errors.length > 20) {
        console.log(`  ...and ${summary.errors.length - 20} more`);
      }
    }
    if (!opts.commit) {
      console.log('');
      console.log('[import] dry-run only — nothing was written. Re-run with --commit to apply.');
    }
  } catch (err) {
    const message = (err as Error).message || 'Unknown error';
    if (batchId) {
      try {
        await failBatch(batchId, message);
      } catch (logErr) {
        console.error('[import] failed to mark batch failed', logErr);
      }
    }
    throw err;
  } finally {
    await getPool().end();
  }
}

main().catch((err) => {
  console.error('[import] error:', err);
  process.exit(1);
});
