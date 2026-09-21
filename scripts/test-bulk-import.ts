/**
 * No-DB assertion test for the bulk-import composite-field mapping
 * (NAUPA-II / FL DFS style files). Mirrors scripts/test-import.ts in style.
 *
 * Run:
 *   TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}' \
 *   npx ts-node --transpile-only -r tsconfig-paths/register scripts/test-bulk-import.ts
 */
import {
  buildFieldIndex,
  canonicalizeRecord,
  parseMoney,
} from '../lib/import/columns';

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(
    `${ok ? '✅' : '❌'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (expected ${JSON.stringify(expected)})`}`,
  );
}

function main() {
  // --- (a) NAUPA-style split name + split address -------------------------
  console.log('\n(a) NAUPA-style split columns:');
  const naupaHeaders = [
    'Property ID Number',
    'Owner Last Name',
    'Owner First Name',
    'Owner Middle Name',
    'Owner Address 1',
    'Owner Address 2',
    'Owner City',
    'Owner State',
    'Owner Zip',
    'Current Cash Balance',
    'Holder Name',
    'Property Type Code',
  ];
  const naupaIdx = buildFieldIndex(naupaHeaders);
  check('  fl_property_id mapped', naupaIdx.direct.get('Property ID Number'), 'fl_property_id');
  check('  nameParts.first', naupaIdx.nameParts.first, 'Owner First Name');
  check('  nameParts.middle', naupaIdx.nameParts.middle, 'Owner Middle Name');
  check('  nameParts.last', naupaIdx.nameParts.last, 'Owner Last Name');
  check('  addressParts order', JSON.stringify(naupaIdx.addressParts), JSON.stringify(['Owner Address 1', 'Owner Address 2']));
  check('  cityKey', naupaIdx.cityKey, 'Owner City');
  check('  stateKey', naupaIdx.stateKey, 'Owner State');
  check('  zipKey', naupaIdx.zipKey, 'Owner Zip');
  check('  value mapped', naupaIdx.direct.get('Current Cash Balance'), 'value');
  check('  reported_by mapped', naupaIdx.direct.get('Holder Name'), 'reported_by');
  check('  property_type mapped', naupaIdx.direct.get('Property Type Code'), 'property_type');

  const naupaRow = canonicalizeRecord(
    {
      'Property ID Number': '135893840.0',
      'Owner Last Name': 'Bishop',
      'Owner First Name': 'Marian',
      'Owner Middle Name': 'A',
      'Owner Address 1': '512 Hepburn Ave',
      'Owner Address 2': 'Apt 4',
      'Owner City': 'Jacksonville',
      'Owner State': 'FL',
      'Owner Zip': '32205',
      'Current Cash Balance': '$1,234.50',
      'Holder Name': 'Acme Bank',
      'Property Type Code': 'AC01',
    },
    naupaIdx,
    2,
  );
  check('  row not null', naupaRow !== null, true);
  check('  composite owner_name', naupaRow?.owner_name, 'Marian A Bishop');
  check('  composite original_address', naupaRow?.original_address, '512 Hepburn Ave, Apt 4, Jacksonville, FL, 32205');
  check('  owner_city', naupaRow?.owner_city, 'Jacksonville');
  check('  value parsed', naupaRow?.value, 1234.5);
  check('  fl_property_id float artifact stripped', naupaRow?.fl_property_id, '135893840');
  check('  reported_by', naupaRow?.reported_by, 'Acme Bank');
  check('  property_type', naupaRow?.property_type, 'AC01');
  check('  batch_code null', naupaRow?.batch_code, null);
  check('  deceased false', naupaRow?.deceased, false);
  check('  rowNumber', naupaRow?.rowNumber, 2);

  // --- (b) flat single-column CSV -----------------------------------------
  console.log('\n(b) flat single-column CSV:');
  const flatHeaders = ['Owner Name', 'Owner Address', 'Amount', 'Account Number'];
  const flatIdx = buildFieldIndex(flatHeaders);
  check('  owner_name mapped', flatIdx.direct.get('Owner Name'), 'owner_name');
  check('  original_address mapped', flatIdx.direct.get('Owner Address'), 'original_address');
  check('  addressParts (line1 only)', JSON.stringify(flatIdx.addressParts), JSON.stringify(['Owner Address']));
  check('  no cityKey', flatIdx.cityKey, undefined);
  const flatRow = canonicalizeRecord(
    {
      'Owner Name': 'BISHOP, MARIAN',
      'Owner Address': '512 Hepburn Ave, Jacksonville, FL 32205',
      Amount: '2500',
      'Account Number': '125882509',
    },
    flatIdx,
    5,
  );
  check('  owner_name', flatRow?.owner_name, 'BISHOP, MARIAN');
  check('  original_address (verbatim)', flatRow?.original_address, '512 Hepburn Ave, Jacksonville, FL 32205');
  check('  value', flatRow?.value, 2500);
  check('  fl_property_id', flatRow?.fl_property_id, '125882509');

  // --- (c) blank account number -> null -----------------------------------
  console.log('\n(c) blank account number returns null:');
  const blankRow = canonicalizeRecord(
    { 'Owner Name': 'No Id Person', 'Owner Address': '1 Main St', Amount: '10', 'Account Number': '  ' },
    flatIdx,
    9,
  );
  check('  returns null', blankRow, null);

  // --- (d) parseMoney -----------------------------------------------------
  console.log('\n(d) parseMoney:');
  check('  "$1,234.50"', parseMoney('$1,234.50'), 1234.5);

  // --- (e) unmapped headers captured --------------------------------------
  console.log('\n(e) unmapped headers captured:');
  const mixedIdx = buildFieldIndex(['Account Number', 'Owner Name', 'Random Column', 'Internal Ref']);
  check('  unmapped list', JSON.stringify(mixedIdx.unmapped), JSON.stringify(['Random Column', 'Internal Ref']));
  check('  known still mapped', mixedIdx.direct.get('Account Number'), 'fl_property_id');

  console.log(`\n${failures === 0 ? '✅ all checks passed' : `❌ ${failures} check(s) failed`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
