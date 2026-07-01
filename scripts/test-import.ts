/**
 * Fixture test: run the importer parser against the real JT ops workbook and
 * assert the column mapping (account number, heir, confirmed address, confidence)
 * is correct. This is the ground-truth check for the spreadsheet format.
 *
 * Run: npx ts-node --transpile-only scripts/test-import.ts
 */
import path from 'node:path';
import fs from 'node:fs';
import { parseSheet } from '../lib/import/parse';
import { deriveHeirFromNotes, normalizeConfidence } from '../lib/import/columns';
import { parseLetterLog } from '../lib/import/letters-log';
import { parseCallLog } from '../lib/import/calls-log';

const FIXTURE = path.join(process.cwd(), 'reference', 'JT Collective Operations System .xlsx');

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? '✅' : '❌'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (expected ${JSON.stringify(expected)})`}`);
}

function main() {
  if (!fs.existsSync(FIXTURE)) {
    console.error(`Fixture not found: ${FIXTURE}`);
    process.exit(1);
  }
  const buffer = fs.readFileSync(FIXTURE);

  // --- APPROVED_IMPORT: clean heir (Relatives) + numeric confidence ---
  const approved = parseSheet(buffer, { sheetName: 'APPROVED_IMPORT' });
  console.log(`\nAPPROVED_IMPORT: ${approved.rows.length} rows, sheet "${approved.sheetName}"`);
  const byId = new Map(approved.rows.map((r) => [r.fl_property_id, r]));

  const marian = byId.get('125882509');
  check('125882509 found', !!marian, true);
  check('  owner_name', marian?.owner_name, 'BISHOP, MARIAN');
  check('  heir_name', marian?.heir_name, 'Nicole Marianna Bishop');
  check('  confirmed_address starts 512 Hepburn', marian?.confirmed_address?.startsWith('512 Hepburn Ave'), true);
  check('  confidence (score 3 -> MID)', marian?.confidence, 'MID');

  const martha = byId.get('136757488');
  check('136757488 confidence (score 4 -> HIGH)', martha?.confidence, 'HIGH');

  // account number float artifact is stripped
  check('no ".0" artifacts in ids', approved.rows.every((r) => !r.fl_property_id.includes('.')), true);

  // --- Leads- Outreach: text confidence + confirmed address ---
  const outreach = parseSheet(buffer, { sheetName: 'Leads- Outreach' });
  console.log(`\nLeads- Outreach: ${outreach.rows.length} rows`);
  const lombard = outreach.rows.find((r) => r.fl_property_id === '128219661');
  check('128219661 found', !!lombard, true);
  check('  owner_name', lombard?.owner_name, 'Lombard, John F');
  check('  confirmed_address contains 82 North St', !!lombard?.confirmed_address?.includes('82 North St'), true);
  const brown = outreach.rows.find((r) => r.fl_property_id === '135893840');
  check('135893840 confidence (Mid -> MID)', brown?.confidence, 'MID');

  // --- notes → heir/deceased derivation ---
  console.log('\nderiveHeirFromNotes:');
  const h1 = deriveHeirFromNotes('Denise Lombard');
  check('  "Denise Lombard" heir', h1.heirName, 'Denise Lombard');
  check('  "Denise Lombard" deceased', h1.deceased, false);
  const h2 = deriveHeirFromNotes('Deceased  Donna M Brown');
  check('  "Deceased Donna M Brown" heir', h2.heirName, 'Donna M Brown');
  check('  "Deceased Donna M Brown" deceased', h2.deceased, true);
  const h3 = deriveHeirFromNotes('current address as of 2024');
  check('  non-name note → no heir', h3.heirName, null);
  check('  non-name note → residual kept', h3.residualNotes, 'current address as of 2024');

  // --- free-text confidence variants ---
  console.log('\nnormalizeConfidence (free text):');
  check('  "TOP TIER" → HIGH', normalizeConfidence('TOP TIER'), 'HIGH');
  check('  "mid high" → MID', normalizeConfidence('mid high'), 'MID');
  check('  "so high" → HIGH', normalizeConfidence('so high'), 'HIGH');
  check('  "A-" → HIGH', normalizeConfidence('A-'), 'HIGH');
  check('  "research" → null', normalizeConfidence('research'), null);

  // --- LETTER_SEND_LOG parser ---
  const letters = parseLetterLog(buffer);
  console.log(`\nLETTER_SEND_LOG: ${letters.rows.length} rows (skippedBadRow=${letters.skippedBadRow})`);
  check('  >1000 letter rows', letters.rows.length > 1000, true);
  check('  all touches in 1..3', letters.rows.every((r) => r.touch >= 1 && r.touch <= 3), true);
  check('  account numbers have no "."', letters.rows.every((r) => !r.fl_property_id.includes('.')), true);
  check('  sentAt is a Date', letters.rows[0]?.sentAt instanceof Date, true);

  // --- Call Log parser ---
  const calls = parseCallLog(buffer);
  console.log(`\nCall Log: ${calls.rows.length} rows (skippedBadRow=${calls.skippedBadRow})`);
  check('  ~19 call rows', calls.rows.length >= 15 && calls.rows.length <= 25, true);
  check('  finds Jeanette Block', calls.rows.some((r) => r.clientName === 'Jeanette Block'), true);

  console.log(`\n${failures === 0 ? '✅ all checks passed' : `❌ ${failures} check(s) failed`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
