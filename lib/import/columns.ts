import type { LeadConfidence } from '@/types';

// ---------------------------------------------------------------------------
// Single source of truth for mapping messy spreadsheet headers (IDI output,
// the JT ops workbook, ad-hoc exports) onto our canonical lead fields.
//
// When a real IDI sample arrives with different header names, add the new
// header to the relevant alias list below — nothing else needs to change.
// ---------------------------------------------------------------------------

export type CanonicalField =
  | 'fl_property_id'
  | 'owner_name'
  | 'property_type'
  | 'reported_by'
  | 'value'
  | 'original_address'
  | 'owner_city'
  | 'confirmed_address'
  | 'heir_name'
  | 'confidence'
  | 'notes'
  | 'batch_code';

export type CanonicalRow = {
  fl_property_id: string;
  owner_name: string | null;
  property_type: string | null;
  reported_by: string | null;
  value: number | null;
  original_address: string | null;
  owner_city: string | null;
  confirmed_address: string | null;
  heir_name: string | null;
  confidence: LeadConfidence | null;
  notes: string | null;
  batch_code: string | null;
  deceased: boolean;
  /** 1-based row number in the source sheet, for error reporting. */
  rowNumber: number;
};

/** Normalize a header cell for fuzzy matching: lowercase, strip punctuation, collapse spaces. */
export function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[`'"]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Canonical field -> accepted (already-normalized) header aliases.
const HEADER_ALIASES: Record<CanonicalField, string[]> = {
  fl_property_id: ['account number', 'account no', 'acct number', 'fl property id', 'property id', 'state record id', 'm', 'property id number', 'holder property id', 'naupa property id', 'prop id'],
  owner_name: ['owner name', 'name', 'client name'],
  property_type: ['property type', 'type', 'property type code', 'naupa code', 'property code', 'prop type'],
  reported_by: ['reported by', 'holder', 'reporting company', 'holder name', 'holder company', 'reporting holder'],
  value: ['amount', 'value', 'balance', 'gross recovery', 'current cash balance', 'cash reported', 'amount reported', 'amount remitted', 'remitted amount', 'property amount', 'current amount due', 'property value', 'reported amount'],
  original_address: ['owner address', 'last reported address', 'original address', 'reported address', 'owner address 1', 'owner address line 1', 'owner street', 'owner addr', 'address line 1', 'reported owner address'],
  owner_city: ['owner city', 'city'],
  confirmed_address: ['confirmed mailing address', 'confirmed address', 'mailing address', 'current address'],
  heir_name: ['relatives', 'relative', 'heir', 'heir name', 'next of kin'],
  confidence: ['confidence', 'score', 'tier'],
  notes: ['notes', 'note', 'personalization note'],
  batch_code: ['batch id', 'batch', 'week id', 'batch id latest'],
};

const ALIAS_TO_FIELD = new Map<string, CanonicalField>();
for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [CanonicalField, string[]][]) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(alias, field);
}

/** Match a single header cell to a canonical field, or null if unrecognized. */
export function matchHeader(raw: unknown): CanonicalField | null {
  return ALIAS_TO_FIELD.get(normalizeHeader(raw)) ?? null;
}

// ---- value normalizers ----------------------------------------------------

/** Account numbers arrive as numbers, floats ("135893840.0"), or strings. Keep digits. */
export function normalizeAccountNumber(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).trim();
  s = s.replace(/\.0+$/, ''); // drop float artifact from numeric cells
  const digits = s.replace(/\D/g, '');
  return digits || s; // fall back to original if it isn't purely numeric
}

export function parseMoney(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const n = parseFloat(String(raw).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * Normalize confidence from text (HIGH/MID/LOW, MEDIUM) or a numeric score.
 * IDI returns a numeric scale (observed 2–4). We bucket: >=4 HIGH, 3 MID, else LOW.
 * Adjust CONFIDENCE_HIGH_MIN / CONFIDENCE_MID_MIN once the real scale is confirmed.
 */
export const CONFIDENCE_HIGH_MIN = 4;
export const CONFIDENCE_MID_MIN = 3;

export function normalizeConfidence(raw: unknown): LeadConfidence | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return bucketScore(raw);
  const s = String(raw).trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(s)) return bucketScore(parseFloat(s));

  // Free-text (the JT ops workbook has ~50 variants: "TOP TIER", "mid high",
  // "so high", "A-", multi-line notes). Scan tokens left-to-right, first match wins.
  for (const word of s.split(/[^a-z]+/).filter(Boolean)) {
    if (word.startsWith('high') || word === 'top') return 'HIGH';
    if (word.startsWith('mid') || word.startsWith('med')) return 'MID';
    if (word.startsWith('low')) return 'LOW';
  }
  // Letter grades (A/B/C…).
  const grade = s.match(/^([a-f])[+-]?$/);
  if (grade) {
    const g = grade[1]!;
    if (g === 'a') return 'HIGH';
    if (g === 'b') return 'MID';
    return 'LOW';
  }
  return null;
}

function bucketScore(n: number): LeadConfidence {
  if (n >= CONFIDENCE_HIGH_MIN) return 'HIGH';
  if (n >= CONFIDENCE_MID_MIN) return 'MID';
  return 'LOW';
}

/** Trim, collapse runs of blank lines, and strip leading/trailing whitespace per line. */
export function cleanMultiline(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  return cleaned || null;
}

export function cleanText(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s || null;
}

/** Uppercase + trim a batch/week code so "Fl-W4-A" and "FL-W4-A" collapse to one. */
export function normalizeBatchCode(raw: unknown): string | null {
  const s = cleanText(raw);
  return s ? s.toUpperCase().replace(/\s+/g, '') : null;
}

/**
 * The older `LEADS- Research`/`Leads- Outreach` tabs stash heir names and
 * "Deceased" flags in the free-text `notes` column (e.g. "Denise Lombard",
 * "Deceased  Donna M Brown"). Pull those apart. If the residual text looks like
 * a person's name it becomes the heir; otherwise it's kept as a note.
 */
export function deriveHeirFromNotes(raw: unknown): {
  heirName: string | null;
  deceased: boolean;
  residualNotes: string | null;
} {
  const text = cleanMultiline(raw);
  if (!text) return { heirName: null, deceased: false, residualNotes: null };

  const deceased = /deceased/i.test(text);
  const candidate = text
    .replace(/deceased/gi, ' ')
    .replace(/\brelative[s]?\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Plausible person name: 2–4 alpha tokens, no digits.
  const isName =
    candidate.length > 0 &&
    !/\d/.test(candidate) &&
    /^[A-Za-z][A-Za-z.'-]*(\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(candidate);

  if (isName) return { heirName: candidate, deceased, residualNotes: null };
  return { heirName: null, deceased, residualNotes: text };
}

// ---------------------------------------------------------------------------
// Composite-field support for NAUPA-II / FL DFS bulk files.
//
// These files split the owner name across last/first/middle columns and the
// address across address-line-1/2 + city/state/zip columns, so a single
// `matchHeader` pass isn't enough. `buildFieldIndex` inspects the header row
// ONCE and precomputes everything reusable; `canonicalizeRecord` then does only
// per-row lookups + normalization (this path runs on millions of rows).
// ---------------------------------------------------------------------------

export type FieldIndex = {
  /** Original header string -> field, for headers that map directly. */
  direct: Map<string, CanonicalField>;
  /** Original header strings, when no single owner_name column exists. */
  nameParts: { last?: string; first?: string; middle?: string };
  /** Ordered original header strings (line 1, line 2) to join into original_address. */
  addressParts: string[];
  cityKey?: string;
  stateKey?: string;
  zipKey?: string;
  /** Headers that matched nothing. */
  unmapped: string[];
};

// name-part header sets (already normalized)
const NAME_LAST = new Set(['owner last name', 'last name', 'owner lastname']);
const NAME_FIRST = new Set(['owner first name', 'first name']);
const NAME_MIDDLE = new Set(['owner middle name', 'middle name', 'middle initial']);
// address-part header sets (already normalized)
const ADDR_LINE2 = new Set(['owner address 2', 'address line 2']);
const ADDR_STATE = new Set(['owner state', 'state']);
const ADDR_ZIP = new Set(['owner zip', 'zip', 'zip code', 'postal code']);

/**
 * Inspect a header row once and precompute a reusable field index: direct
 * header->field mappings plus the split name/address column locations.
 */
export function buildFieldIndex(headers: string[]): FieldIndex {
  const direct = new Map<string, CanonicalField>();
  const nameParts: { last?: string; first?: string; middle?: string } = {};
  const unmapped: string[] = [];
  let line1Header: string | undefined;
  let line2Header: string | undefined;
  let cityKey: string | undefined;
  let stateKey: string | undefined;
  let zipKey: string | undefined;

  for (const header of headers) {
    const norm = normalizeHeader(header);

    // Split name parts (not single-column owner_name).
    if (NAME_LAST.has(norm)) { if (!nameParts.last) nameParts.last = header; continue; }
    if (NAME_FIRST.has(norm)) { if (!nameParts.first) nameParts.first = header; continue; }
    if (NAME_MIDDLE.has(norm)) { if (!nameParts.middle) nameParts.middle = header; continue; }

    // Split address parts (line 2 / state / zip aren't direct-mapped fields).
    if (ADDR_LINE2.has(norm)) { if (!line2Header) line2Header = header; continue; }
    if (ADDR_STATE.has(norm)) { if (!stateKey) stateKey = header; continue; }
    if (ADDR_ZIP.has(norm)) { if (!zipKey) zipKey = header; continue; }

    // Direct field mapping.
    const field = matchHeader(header);
    if (field) {
      direct.set(header, field);
      // address line 1 doubles as the first address part for composite joins.
      if (field === 'original_address' && !line1Header) line1Header = header;
      // city alias also anchors the composite address tail.
      if (field === 'owner_city' && !cityKey) cityKey = header;
      continue;
    }

    unmapped.push(header);
  }

  const addressParts: string[] = [];
  if (line1Header) addressParts.push(line1Header);
  if (line2Header) addressParts.push(line2Header);

  return { direct, nameParts, addressParts, cityKey, stateKey, zipKey, unmapped };
}

/**
 * Build one CanonicalRow from a raw record (keyed by ORIGINAL header strings).
 * Returns null when the row has no usable fl_property_id.
 */
export function canonicalizeRecord(
  raw: Record<string, unknown>,
  idx: FieldIndex,
  rowNumber: number,
): CanonicalRow | null {
  let fl_property_id = '';
  let owner_name: string | null = null;
  let property_type: string | null = null;
  let reported_by: string | null = null;
  let value: number | null = null;
  let owner_city: string | null = null;
  let confirmed_address: string | null = null;
  let heir_name: string | null = null;
  let confidence: LeadConfidence | null = null;
  let notes: string | null = null;

  // Single pass over the recognized direct columns. (Map.forEach rather than
  // for..of so this works regardless of the TS downlevel-iteration target.)
  idx.direct.forEach((field, header) => {
    const v = raw[header];
    switch (field) {
      case 'fl_property_id': fl_property_id = normalizeAccountNumber(v); break;
      case 'owner_name': owner_name = cleanText(v); break;
      case 'property_type': property_type = cleanText(v); break;
      case 'reported_by': reported_by = cleanText(v); break;
      case 'value': value = parseMoney(v); break;
      case 'owner_city': owner_city = cleanText(v); break;
      case 'confirmed_address': confirmed_address = cleanText(v); break;
      case 'heir_name': heir_name = cleanText(v); break;
      case 'confidence': confidence = normalizeConfidence(v); break;
      case 'notes': notes = cleanText(v); break;
      // 'original_address' is handled via addressParts below.
      // 'batch_code' is intentionally ignored (bulk files carry none).
    }
  });

  if (!fl_property_id) return null;

  // owner_name: prefer a single column, else assemble "First Middle Last".
  if (!owner_name) {
    const first = idx.nameParts.first ? cleanText(raw[idx.nameParts.first]) : null;
    const middle = idx.nameParts.middle ? cleanText(raw[idx.nameParts.middle]) : null;
    const last = idx.nameParts.last ? cleanText(raw[idx.nameParts.last]) : null;
    const assembled = [first, middle, last].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    owner_name = assembled || null;
  }

  // owner_city from the city column (same header as any direct owner_city).
  if (!owner_city && idx.cityKey) owner_city = cleanText(raw[idx.cityKey]);

  // original_address: join address parts, then append city/state/zip if present.
  const addrPieces: string[] = [];
  for (const h of idx.addressParts) {
    const c = cleanText(raw[h]);
    if (c) addrPieces.push(c);
  }
  const cityVal = idx.cityKey ? cleanText(raw[idx.cityKey]) : null;
  const stateVal = idx.stateKey ? cleanText(raw[idx.stateKey]) : null;
  const zipVal = idx.zipKey ? cleanText(raw[idx.zipKey]) : null;
  if (cityVal) addrPieces.push(cityVal);
  if (stateVal) addrPieces.push(stateVal);
  if (zipVal) addrPieces.push(zipVal);
  const original_address = addrPieces.length ? addrPieces.join(', ') : null;

  return {
    fl_property_id,
    owner_name,
    property_type,
    reported_by,
    value,
    original_address,
    owner_city,
    confirmed_address,
    heir_name,
    confidence,
    notes,
    batch_code: null,
    deceased: false,
    rowNumber,
  };
}
