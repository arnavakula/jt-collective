export const BANNED_PATTERNS: RegExp[] = [
  /\d+\s*%/,
  /fee[s]?\s+(of|is|are)/i,
  /recovery\s+agreement/i,
  /contingency/i,
  /you\s+owe/i,
  /you\s+will\s+pay/i,
  /contract/i,
];

export const COMPLIANCE_REJECT_MESSAGE =
  'Template contains prohibited language. Letters may not include fee terms, ' +
  'percentages, or contract language (FL 717.135(6)).';

export function findBannedMatch(html: string): RegExp | null {
  const plain = html.replace(/<[^>]+>/g, ' ');
  for (const re of BANNED_PATTERNS) {
    if (re.test(plain)) return re;
  }
  return null;
}

export function isCompliant(html: string): boolean {
  return findBannedMatch(html) === null;
}
