// SELECTOR MAINTENANCE: Update selectors here if the site changes.
// fltreasurehunt.gov is a React SPA; selectors are not part of any public contract.
// If a step breaks, look at the actual rendered DOM (Playwright codegen or DevTools)
// and replace the constants in SELECTORS below.
//
// ===== KNOWN BLOCKER (verified 2026-05): reCAPTCHA =====
// Every search submission is gated by Google reCAPTCHA. The "Search" button is
// disabled until the captcha is solved. Plain headless Playwright cannot solve it.
// Options before this scraper can ingest real records:
//   1. Integrate a captcha-solving service (2Captcha, Anti-Captcha) and wire the
//      token into the page before clicking Search. ~$2/1000 captchas + 10-30s each.
//   2. Find a public bulk-data source from FL DFS (NAUPA file, FOIA request, etc.)
//      and replace this scraper with an importer.
//   3. Manual-paste workflow in the CRM (operators run searches by hand).
// Until one of those is in place, runScrape() will produce 0 inserts.
//
// ===== KNOWN DYNAMIC IDS =====
// Input element names/IDs are suffixed per session (e.g. `lastName_542265`).
// Use `name^="lastName_"` selectors, NOT exact IDs.

import { chromium, type Browser, type Page } from 'playwright';
import { getPool } from './db';

const TARGET_URL = 'https://www.fltreasurehunt.gov/ClaimSearch';

const SELECTORS = {
  // Initial gate: pick "Search for a Person" before the form is rendered.
  personButton: 'button:has-text("a Person")',

  // Form fields (dynamic IDs; use stable name prefixes).
  lastNameInput: 'input[name^="lastName_"]',
  firstNameInput: 'input[name^="firstName_"]',
  cityInput: 'input[name^="city_"]',

  // Submit.
  searchButton: 'button[aria-label="Search"]',
  clearButton: 'button[aria-label="Clear"]',

  // Results — actual DOM TBD: only confirmable after a captcha pass. The site
  // showed no `<table>` after submit; results may render as a card list or
  // virtualized rows. Update once a real search succeeds.
  resultsContainer: 'table, [role="table"], [data-results]',
  resultRow: 'table tbody tr, [role="row"]',
  nextButton:
    'button:has-text("Next"), a:has-text("Next"), button[aria-label*="next" i], a[aria-label*="next" i]',

  // Captcha presence — used to detect the blocker so we can fail fast.
  recaptchaIframe: 'iframe[src*="recaptcha"]',
};

const PAGE_LOAD_TIMEOUT = 30_000;
const STEP_TIMEOUT = 15_000;

const COMMON_SURNAMES = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones',
  'Garcia', 'Miller', 'Davis', 'Rodriguez', 'Martinez',
];

const MIN_VALUE_THRESHOLD = Number(process.env.MIN_VALUE_THRESHOLD ?? 100);

type RawRecord = {
  fl_property_id: string;
  owner_name: string;
  property_type: string | null;
  reported_by: string | null;
  value: number | null;
  original_address: string | null;
};

function parseMoney(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[$,\s]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

async function safeStep<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw new Error(`Step "${label}" failed: ${(err as Error).message}`);
  }
}

async function extractRowsOnPage(page: Page): Promise<RawRecord[]> {
  return page.$$eval(SELECTORS.resultRow, (rows) => {
    return rows
      .map((row) => {
        const cells = row.querySelectorAll('td, [role="cell"]');
        if (cells.length === 0) return null;
        const text = (idx: number) => (cells[idx]?.textContent ?? '').trim();
        // Best-effort column mapping. Real columns are unknown until a successful
        // search; update once the captcha block is resolved.
        return {
          fl_property_id: text(0),
          owner_name: text(1),
          property_type: text(2) || null,
          reported_by: text(3) || null,
          value: text(4) || null,
          original_address: text(5) || null,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null && r.fl_property_id !== '');
  }).then((rows) =>
    rows.map((r) => ({
      fl_property_id: r.fl_property_id,
      owner_name: r.owner_name,
      property_type: r.property_type,
      reported_by: r.reported_by,
      value: parseMoney(r.value),
      original_address: r.original_address,
    }))
  );
}

async function searchAndCollect(page: Page, lastName: string): Promise<RawRecord[]> {
  const collected: RawRecord[] = [];

  // Ensure the form is on screen (clicking "a Person" reveals it; safe to re-click).
  const personBtn = page.locator(SELECTORS.personButton).first();
  if (await personBtn.count()) {
    await safeStep('click "a Person"', () => personBtn.click({ timeout: STEP_TIMEOUT }));
    await page.waitForTimeout(1000);
  }

  await safeStep(`fill last name "${lastName}"`, async () => {
    await page.fill(SELECTORS.lastNameInput, lastName, { timeout: STEP_TIMEOUT });
  });

  // If a captcha is on the page, surface a clear error.
  const captchaCount = await page.locator(SELECTORS.recaptchaIframe).count();
  if (captchaCount > 0) {
    throw new Error(
      'reCAPTCHA detected on search form — automation cannot solve it. ' +
        'See top-of-file note for options.'
    );
  }

  await safeStep('click search', async () => {
    await page.click(SELECTORS.searchButton, { timeout: STEP_TIMEOUT });
  });

  await safeStep('wait for results', async () => {
    await page.waitForSelector(SELECTORS.resultsContainer, { timeout: PAGE_LOAD_TIMEOUT });
  });

  let pageNumber = 1;
  for (;;) {
    const records = await extractRowsOnPage(page);
    collected.push(...records);

    const next = page.locator(SELECTORS.nextButton).first();
    const hasNext = (await next.count()) > 0 && (await next.isEnabled().catch(() => false));
    if (!hasNext) break;

    pageNumber++;
    if (pageNumber > 50) break;

    await safeStep(`click next (page ${pageNumber})`, async () => {
      await next.click({ timeout: STEP_TIMEOUT });
    });
    await page.waitForLoadState('networkidle', { timeout: PAGE_LOAD_TIMEOUT }).catch(() => {});
  }

  return collected;
}

async function insertIfNew(batchId: string, record: RawRecord): Promise<boolean> {
  if (record.value !== null && record.value < MIN_VALUE_THRESHOLD) return false;

  const pool = getPool();
  const existing = await pool.query<{ id: string }>(
    'SELECT id FROM leads WHERE fl_property_id = $1 LIMIT 1',
    [record.fl_property_id]
  );
  if (existing.rows.length > 0) return false;

  await pool.query(
    `INSERT INTO leads
       (fl_property_id, owner_name, property_type, reported_by, value, original_address, status, batch_id)
     VALUES ($1, $2, $3, $4, $5, $6, 'scraped', $7)`,
    [
      record.fl_property_id,
      record.owner_name,
      record.property_type,
      record.reported_by,
      record.value,
      record.original_address,
      batchId,
    ]
  );
  return true;
}

export async function runScrape(batchId: string): Promise<number> {
  let browser: Browser | null = null;
  let inserted = 0;
  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled',
      ],
    });
    const ctx = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      locale: 'en-US',
      timezoneId: 'America/New_York',
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
    });
    await ctx.addInitScript(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Object.defineProperty((globalThis as any).navigator, 'webdriver', { get: () => false });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(STEP_TIMEOUT);

    await safeStep('navigate to search page', async () => {
      await page.goto(TARGET_URL, { waitUntil: 'networkidle', timeout: PAGE_LOAD_TIMEOUT });
    });

    for (const surname of COMMON_SURNAMES) {
      try {
        const records = await searchAndCollect(page, surname);
        console.log(`[scrape] surname=${surname} found=${records.length}`);
        for (const r of records) {
          if (await insertIfNew(batchId, r)) inserted++;
        }
      } catch (err) {
        console.error(`[scrape] surname=${surname} failed:`, (err as Error).message);
        await page.goto(TARGET_URL, { waitUntil: 'networkidle' }).catch(() => {});
      }
    }
  } finally {
    if (browser) await browser.close();
  }
  return inserted;
}
