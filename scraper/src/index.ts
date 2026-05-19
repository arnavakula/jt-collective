import http from 'node:http';
import { getPool, closePool } from './db';
import { generateBatchCode } from './batch-code';
import { runScrape } from './scrape';

const PORT = Number(process.env.PORT ?? 8081);

function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

async function createBatch(triggeredBy: string | null): Promise<string> {
  const pool = getPool();
  const code = generateBatchCode();
  const today = new Date().toISOString().slice(0, 10);
  // Codes can repeat within a week; suffix with a short random tag to keep uniqueness.
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const finalCode = `${code}-${suffix}`;
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO batches (batch_code, run_date, status, triggered_by)
     VALUES ($1, $2, 'running', $3)
     RETURNING id`,
    [finalCode, today, triggeredBy]
  );
  return rows[0]!.id;
}

async function finishBatch(batchId: string, count: number): Promise<void> {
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

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, { status: 'ok' });
  }

  if (req.method === 'POST' && req.url === '/run') {
    const secret = req.headers['x-scraper-secret'];
    if (!process.env.SCRAPER_SECRET || secret !== process.env.SCRAPER_SECRET) {
      return send(res, 401, { error: 'Unauthorized' });
    }

    let triggeredBy: string | null = null;
    try {
      const raw = await readBody(req);
      if (raw) {
        const parsed = JSON.parse(raw) as { triggeredBy?: unknown };
        if (typeof parsed.triggeredBy === 'string' && isUuid(parsed.triggeredBy)) {
          triggeredBy = parsed.triggeredBy;
        }
      }
    } catch {
      // ignore body parsing errors — triggeredBy is optional
    }

    let batchId: string;
    try {
      batchId = await createBatch(triggeredBy);
    } catch (err) {
      console.error('[scraper] failed to create batch', err);
      return send(res, 500, { error: 'Failed to create batch' });
    }

    // Respond immediately and run the actual scrape in the background.
    send(res, 202, { message: 'Scrape run started', batchId });

    setImmediate(async () => {
      console.log(`[scraper] starting batch ${batchId}`);
      try {
        const count = await runScrape(batchId);
        await finishBatch(batchId, count);
        console.log(`[scraper] batch ${batchId} completed; inserted ${count}`);
      } catch (err) {
        const message = (err as Error).message || 'Unknown error';
        console.error(`[scraper] batch ${batchId} failed`, err);
        try {
          await failBatch(batchId, message);
        } catch (logErr) {
          console.error('[scraper] failed to record batch failure', logErr);
        }
      }
    });
    return;
  }

  send(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`[scraper] listening on :${PORT}`);
});

async function shutdown() {
  console.log('[scraper] shutting down');
  server.close();
  await closePool();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
