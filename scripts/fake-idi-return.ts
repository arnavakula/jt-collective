/**
 * Dev helper: generate a synthetic "IDI return" .xlsx from leads currently in
 * the `enriching` status (i.e. ones you just exported). Lets you test the IDI
 * import path end-to-end without the real vendor.
 *
 * Run: npx ts-node --transpile-only scripts/fake-idi-return.ts [outfile.xlsx]
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import * as XLSX from 'xlsx';
import { getPool } from '../lib/db';

loadEnv({ path: '.env.local' });

async function main() {
  const outFile = process.argv[2] ?? path.join(process.cwd(), 'idi-return-sample.xlsx');
  const pool = getPool();
  const { rows } = await pool.query<{
    fl_property_id: string;
    owner_name: string;
    original_address: string | null;
  }>(
    `SELECT fl_property_id, owner_name, original_address
       FROM leads WHERE status = 'enriching' ORDER BY created_at LIMIT 500`
  );

  if (rows.length === 0) {
    console.log('No leads in "enriching" status. Export some leads to IDI first.');
    await pool.end();
    return;
  }

  const cities = ['Orlando', 'Tampa', 'Jupiter', 'Miami', 'Sarasota'];
  const data = rows.map((r, i) => {
    const last = r.owner_name.split(',')[0]?.trim() || 'Family';
    return {
      'Account Number': r.fl_property_id,
      'Owner Name': r.owner_name,
      'Confirmed Mailing Address': `${100 + i} Maple St,\n${cities[i % cities.length]}, FL, 32${String(100 + i).slice(-3)}`,
      Relatives: `${['Jordan', 'Casey', 'Morgan', 'Riley'][i % 4]} ${last}`,
      Confidence: (i % 4) + 2, // 2..5
    };
  });

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'IDI Results');
  XLSX.writeFile(wb, outFile);
  console.log(`Wrote ${rows.length} fake IDI results to ${outFile}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
