/**
 * Legal form suffixes and patterns for organization detection
 */

import type { LegalForm } from '../types';

export interface LegalFormEntry {
  id: LegalForm;
  patterns: string[];
  /** Whether this is a strong signal (high confidence) */
  strong: boolean;
}

/**
 * Legal form entries with their patterns.
 * Patterns are normalized (uppercase, periods removed) for matching.
 */
export const LEGAL_FORM_ENTRIES: readonly LegalFormEntry[] = [
  // US corporate forms (strong)
  { id: 'Inc', patterns: ['INC', 'INCORPORATED'], strong: true },
  { id: 'Corp', patterns: ['CORP', 'CORPORATION'], strong: true },
  { id: 'LLC', patterns: ['LLC', 'L L C', 'L.L.C.'], strong: true },
  { id: 'LLP', patterns: ['LLP', 'L L P', 'L.L.P.'], strong: true },
  { id: 'LP', patterns: ['LP', 'L P', 'L.P.'], strong: true },

  // UK/Commonwealth forms (strong)
  { id: 'Ltd', patterns: ['LTD', 'LIMITED', 'CO, LTD', 'CO LTD'], strong: true },
  { id: 'PtyLtd', patterns: ['PTY LTD', 'PTY. LTD.'], strong: true },
  { id: 'PLC', patterns: ['PLC', 'P L C', 'P.L.C.'], strong: true },

  // European & LATAM forms (strong)
  { id: 'GmbH', patterns: ['GMBH', 'G M B H', 'GMBH & CO KG'], strong: true },
  { id: 'AG', patterns: ['AG', 'A G'], strong: true },
  { id: 'SA', patterns: ['SA', 'S A', 'S.A.', 'SA DE CV', 'S.A. DE C.V.'], strong: true },
  { id: 'SAS', patterns: ['SAS', 'S A S', 'S.A.S.'], strong: true },
  { id: 'SASU', patterns: ['SASU', 'S.A.S.U.'], strong: true },
  { id: 'SARL', patterns: ['SARL', 'S.A.R.L.'], strong: true },
  { id: 'EURL', patterns: ['EURL', 'E.U.R.L.'], strong: true },
  { id: 'SNC', patterns: ['SNC', 'S.N.C.'], strong: true },
  { id: 'SL', patterns: ['SL', 'S.L.', 'SLU', 'S.L.U.'], strong: true },
  { id: 'SAPI', patterns: ['SAPI', 'S.A.P.I.', 'SAPI DE CV', 'S.A.P.I. DE C.V.'], strong: true },
  { id: 'SC', patterns: ['S.C.'], strong: true },
  { id: 'BV', patterns: ['BV', 'B V', 'B.V.'], strong: true },
  { id: 'NV', patterns: ['NV', 'N V', 'N.V.'], strong: true },
  { id: 'Oy', patterns: ['OY'], strong: true },
  { id: 'AB', patterns: ['AB'], strong: true },
  { id: 'SRL', patterns: ['SRL', 'S R L', 'S.R.L.', 'S DE RL', 'S. DE R.L.'], strong: true },
  { id: 'SpA', patterns: ['SPA', 'S P A', 'S.P.A.'], strong: true },

  // Institutional forms (strong)
  { id: 'Trust', patterns: ['TRUST'], strong: true },
  { id: 'Foundation', patterns: ['FOUNDATION', 'FONDATION', 'FUNDACIÓN', 'FUNDACION'], strong: true },

  // Weaker signals (need context)
  { id: 'Company', patterns: ['COMPANY'], strong: false },
  { id: 'Co', patterns: ['CO'], strong: false },
];

/**
 * Build a map of normalized pattern -> LegalFormEntry for fast lookup
 */
export function buildLegalFormIndex(): Map<string, LegalFormEntry> {
  const map = new Map<string, LegalFormEntry>();
  for (const entry of LEGAL_FORM_ENTRIES) {
    for (const pattern of entry.patterns) {
      const key = normalizeForMatch(pattern);
      if (!map.has(key)) {
        map.set(key, entry);
      }
    }
  }
  return map;
}

/**
 * Normalize a string for matching (uppercase, remove periods, collapse spaces)
 */
export function normalizeForMatch(value: string): string {
  return value
    .toUpperCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const LEGAL_FORM_INDEX = buildLegalFormIndex();

/**
 * Check if a token matches a legal form suffix
 */
export function matchLegalForm(token: string): LegalFormEntry | undefined {
  const normalized = normalizeForMatch(token);
  return LEGAL_FORM_INDEX.get(normalized);
}

const LEGAL_SUFFIX_CORE =
  'gmbh\\s*&\\s*co\\.?\\s*kg|' +
  's\\.?a\\.?p\\.?i\\.?\\s+de\\s+c\\.?v\\.?|' +
  's\\.?a\\.?\\s+de\\s+c\\.?v\\.?|' +
  's\\.?\\s+de\\s+r\\.?l\\.?|' +
  'pty\\.?\\s+ltd\\.?|' +
  'co\\.?,\\s*ltd\\.?|' +
  'inc\\.?|incorporated|' +
  'corp\\.?|corporation|' +
  'l\\.?l\\.?c\\.?|' +
  'l\\.?l\\.?p\\.?|' +
  'l\\.?p\\.?|' +
  'ltd\\.?|limited|' +
  'p\\.?l\\.?c\\.?|' +
  'gmbh|' +
  's\\.?a\\.?r\\.?l\\.?|' +
  'e\\.?u\\.?r\\.?l\\.?|' +
  's\\.?a\\.?s\\.?u\\.?|' +
  's\\.?a\\.?s\\.?|' +
  's\\.?n\\.?c\\.?|' +
  's\\.?r\\.?l\\.?|' +
  's\\.?p\\.?a\\.?|' +
  's\\.?l\\.?u\\.?|' +
  's\\.?l\\.?|' +
  's\\.?a\\.?|' +
  's\\.c\\.|' +
  'b\\.?v\\.?|' +
  'n\\.?v\\.?|' +
  'ag|' +
  'oy|' +
  'ab|' +
  'trust|foundation|fondation|fundaci[oó]n';

/**
 * Regex to match legal suffixes at the end of a string.
 * Captures optional preceding comma + the suffix.
 */
export const LEGAL_SUFFIX_END_RE = new RegExp(
  `(?:,\\s*|\\s+)(${LEGAL_SUFFIX_CORE})\\.?$`,
  'i'
);

/**
 * Regex for unambiguous comma-legal forms ("Acme, Inc.", "Acme, LLC", "Acme, LLP", "Acme, S.A.").
 * Deliberately excludes short 2-letter forms that collide with reversed initials or person post-nominals
 * (e.g. "Smith, A.G.", "Jackson, S.L.", "Jane Doe, S.C.").
 */
const COMMA_LEGAL_CORE =
  'gmbh\\s*&\\s*co\\.?\\s*kg|' +
  's\\.?a\\.?p\\.?i\\.?\\s+de\\s+c\\.?v\\.?|' +
  's\\.?a\\.?\\s+de\\s+c\\.?v\\.?|' +
  's\\.?\\s+de\\s+r\\.?l\\.?|' +
  'pty\\.?\\s+ltd\\.?|' +
  'co\\.?,\\s*ltd\\.?|' +
  'inc\\.?|incorporated|' +
  'corp\\.?|corporation|' +
  'l\\.?l\\.?c\\.?|' +
  'l\\.?l\\.?p\\.?|' +
  'ltd\\.?|limited|' +
  'p\\.?l\\.?c\\.?|' +
  'gmbh|' +
  's\\.?a\\.?r\\.?l\\.?|' +
  'e\\.?u\\.?r\\.?l\\.?|' +
  's\\.?a\\.?s\\.?u\\.?|' +
  's\\.?a\\.?s\\.?|' +
  's\\.?r\\.?l\\.?|' +
  's\\.?p\\.?a\\.?|' +
  's\\.?a\\.|' +
  'trust|foundation|fondation|fundaci[oó]n';

export const COMMA_LEGAL_RE = new RegExp(
  `,\\s*(${COMMA_LEGAL_CORE})\\.?$`,
  'i'
);

/**
 * Short 2-letter legal abbreviations that can collide with real surnames ("Maria Sa", "John Ag", "Jane Doe, S.C.")
 * unless written in uppercase or with dots (and not after a comma with a person-like base name).
 */
const AMBIGUOUS_SHORT_LEGAL = new Set(['SA', 'SL', 'AG', 'BV', 'NV', 'AB', 'LP', 'SC']);

function isPlausibleLegalSuffix(rawSuffix: string, hadComma: boolean, baseName: string): boolean {
  const norm = normalizeForMatch(rawSuffix);
  if (hadComma && AMBIGUOUS_SHORT_LEGAL.has(norm)) {
    // Allow ", S.A." (unambiguous comma-legal) only if dotted and not colliding with person post-nominals
    if (norm === 'SA' && /s\.a\./i.test(rawSuffix)) return true;
    // For other ambiguous 2-letter forms after a comma (S.C., S.L., B.V., N.V., L.P., AG),
    // require 3+ words in baseName so 1-2 word personal names ("Smith, A.G.", "Jane Doe, S.C.") aren't coerced.
    if (baseName.split(/\s+/).filter(Boolean).length < 3) {
      return false;
    }
  }
  if (!AMBIGUOUS_SHORT_LEGAL.has(norm)) return true;
  if (/[.]/.test(rawSuffix)) return true;
  // Require uppercase (e.g. "ACME SA", "Acme LP", "Acme AG") to avoid matching "Maria Sa"
  const letters = rawSuffix.replace(/[^\p{L}]/gu, '');
  return letters.length > 0 && letters === letters.toUpperCase();
}

/**
 * Extract legal suffix from a string if present at the end.
 * Requires a non-empty baseName (so bare "Trust" or "Inc." alone returns null).
 */
export function extractLegalSuffix(text: string): { baseName: string; suffix: string; legalForm: LegalForm } | null {
  const commaMatch = text.match(COMMA_LEGAL_RE);
  if (commaMatch) {
    const rawSuffix = commaMatch[1];
    const baseName = text.slice(0, commaMatch.index!).replace(/[,\s]+$/, '').trim();
    if (!baseName) return null;
    if (!isPlausibleLegalSuffix(rawSuffix, true, baseName)) return null;
    const entry = matchLegalForm(rawSuffix);
    return {
      baseName,
      suffix: commaMatch[0].trim(),
      legalForm: entry?.id ?? 'UnknownLegalForm',
    };
  }

  const endMatch = text.match(LEGAL_SUFFIX_END_RE);
  if (endMatch) {
    const rawSuffix = endMatch[1];
    const hadComma = endMatch[0].trimStart().startsWith(',');
    const baseName = text.slice(0, endMatch.index!).replace(/[,\s]+$/, '').trim();
    if (!baseName) return null;
    if (!isPlausibleLegalSuffix(rawSuffix, hadComma, baseName)) return null;
    const entry = matchLegalForm(rawSuffix);
    return {
      baseName,
      suffix: rawSuffix,
      legalForm: entry?.id ?? 'UnknownLegalForm',
    };
  }

  return null;
}

/**
 * Check if text has a legal suffix (quick boolean check)
 */
export function hasLegalSuffix(text: string): boolean {
  return extractLegalSuffix(text) !== null;
}
