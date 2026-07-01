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
  fl_property_id: ['account number', 'account no', 'acct number', 'fl property id', 'property id', 'state record id', 'm'],
  owner_name: ['owner name', 'name', 'client name'],
  property_type: ['property type', 'type'],
  reported_by: ['reported by', 'holder', 'reporting company'],
  value: ['amount', 'value', 'balance', 'gross recovery'],
  original_address: ['owner address', 'last reported address', 'original address', 'reported address'],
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
