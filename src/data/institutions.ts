/**
 * Institution phrases and patterns for organization detection
 */

import type { LegalForm } from '../types';

export interface InstitutionPhrase {
  pattern: RegExp;
  legalForm: LegalForm;
  /** Whether this is a strong signal */
  strong: boolean;
}

export interface TerminalOrganizationNounMatch {
  raw: string;
  kind: string;
}

/**
 * Institution phrase patterns (English, French, Spanish).
 * Checked against the normalized string (with annotations stripped).
 */
export const INSTITUTION_PHRASES: readonly InstitutionPhrase[] = [
  // Banking/Financial (strong)
  { pattern: /\bbank\s+of\b/i, legalForm: 'Bank', strong: true },
  { pattern: /\bbanque\s+(?:de|du|des|d')\b/i, legalForm: 'Bank', strong: true },
  { pattern: /\bbanco\s+(?:de|del)\b/i, legalForm: 'Bank', strong: true },
  { pattern: /\bfirst\s+national\s+bank\b/i, legalForm: 'Bank', strong: true },
  { pattern: /\btrust\s+company\b/i, legalForm: 'TrustCompany', strong: true },
  { pattern: /\bcredit\s+union\b/i, legalForm: 'CreditUnion', strong: true },
  { pattern: /\bsavings\s+(?:and\s+)?loan\b/i, legalForm: 'Bank', strong: true },
  { pattern: /\b(?:national|federal)\s+bank\b/i, legalForm: 'Bank', strong: true },

  // Educational (strong)
  { pattern: /\buniversity\s+of\b/i, legalForm: 'University', strong: true },
  { pattern: /\S+\s+university$/i, legalForm: 'University', strong: true },
  { pattern: /\buniversit[eé]\s+(?:de|du|des|d')\b/i, legalForm: 'University', strong: true },
  { pattern: /\buniversidad\s+(?:de|del)\b/i, legalForm: 'University', strong: true },
  { pattern: /\bcollege\s+of\b/i, legalForm: 'University', strong: true },
  { pattern: /\binstitute\s+of\b/i, legalForm: 'University', strong: true },
  { pattern: /\binstitut\s+(?:de|du|des|d')\b/i, legalForm: 'University', strong: true },
  { pattern: /\binstituto\s+(?:de|del)\b/i, legalForm: 'University', strong: true },

  // Healthcare (strong)
  { pattern: /\S+\s+hospital\b|\bhospital\s+(?:of|de|del)\b/i, legalForm: 'Hospital', strong: true },
  { pattern: /\bh[oô]pital\b/i, legalForm: 'Hospital', strong: true },
  { pattern: /\bmedical\s+center\b/i, legalForm: 'Hospital', strong: true },
  { pattern: /\S+\s+clinic\b/i, legalForm: 'Hospital', strong: false },

  // Religious (strong)
  { pattern: /\bchurch\s+of\b/i, legalForm: 'Church', strong: true },
  { pattern: /\S+\s+church$/i, legalForm: 'Church', strong: true },
  { pattern: /\S+\s+ministry\b|\bministry\s+of\b/i, legalForm: 'Church', strong: true },
  { pattern: /\S+\s+synagogue\b/i, legalForm: 'Church', strong: true },
  { pattern: /\S+\s+mosque\b/i, legalForm: 'Church', strong: true },
  { pattern: /\S+\s+temple\b/i, legalForm: 'Church', strong: false },

  // Nonprofit / Foundations (French & Spanish leading phrases)
  { pattern: /\bfondation\s+\S+/i, legalForm: 'Foundation', strong: true },
  { pattern: /\bfundaci[oó]n\s+\S+/i, legalForm: 'Foundation', strong: true },
  { pattern: /\bassociation\s+(?:de|des|du|d'|pour)\b/i, legalForm: 'Nonprofit', strong: true },
  { pattern: /\basociaci[oó]n\s+(?:de|del|para)\b/i, legalForm: 'Nonprofit', strong: true },
  { pattern: /\bsoci[eé]t[eé]\s+(?:de|des|du|d'|g[eé]n[eé]rale)\b/i, legalForm: 'Company', strong: true },
  { pattern: /\bcompa[nñ][ií]a\s+(?:de|del)\b/i, legalForm: 'Company', strong: true },

  // Government (strong)
  { pattern: /\bcity\s+of\b/i, legalForm: 'Government', strong: true },
  { pattern: /\bcounty\s+of\b/i, legalForm: 'Government', strong: true },
  { pattern: /\bstate\s+of\b/i, legalForm: 'Government', strong: true },
  { pattern: /\bdepartment\s+of\b/i, legalForm: 'Government', strong: true },
  { pattern: /\bgovernment\s+of\b/i, legalForm: 'Government', strong: true },
  { pattern: /\boffice\s+of\b/i, legalForm: 'Government', strong: false },
  { pattern: /\bminist[eè]re\s+(?:de|du|des|d')\b/i, legalForm: 'Government', strong: true },
  { pattern: /\bministerio\s+(?:de|del)\b/i, legalForm: 'Government', strong: true },
];

/**
 * Weak organization keywords (need additional context)
 */
export const ORG_WEAK_KEYWORDS_RE = /\b(bank|trust|holdings|partners|group|company|co\.|associates|enterprises|services|solutions|consulting)\b/i;

export const TERMINAL_ORGANIZATION_NOUNS = [
  'Company',
  'Co.',
  'Laboratory',
  'Laboratories',
  'Institution',
  'Institute',
  'University',
  'College',
  'School',
  'Museum',
  'Library',
  'Archive',
  'Archives',
  'Foundation',
  'Association',
  'Society',
  'Department',
  'Agency',
  'Commission',
  'Church',
  'Hospital',
  'Bank',
  'Railroad',
  'Railway',
  'Press',
  'Studio',
  'Gallery',
  // French / Spanish terminal organization nouns
  'Compagnie',
  'Société',
  'Fondation',
  'Université',
  'Hôpital',
  'Banque',
  'Ministère',
  'Institut',
  'Compañía',
  'Sociedad',
  'Fundación',
  'Universidad',
  'Instituto',
  'Banco',
  'Ministerio',
  'Asociación',
] as const;

const TERMINAL_ORG_NOUN_RE = new RegExp(
  `\\S+\\s+(${TERMINAL_ORGANIZATION_NOUNS
    .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})\\.?$`,
  'iu'
);

/**
 * Unpunctuated "Co" at the end of a multi-word organization name (e.g. "Ford Motor Co",
 * "The Ford Motor Co", "Tiffany & Co"), requiring an explicit commercial/org cue in the
 * preceding tokens so people named "Mary Ann Co" or "Juan Miguel Co" are never misclassified.
 */
const TERMINAL_UNPUNCTUATED_CO_RE = /^(.+?)\s+(co)$/i;
const ORG_CUE_BEFORE_CO_RE = /(?:&|\b(?:motor|motors|electric|oil|steel|railroad|railway|gas|power|water|telephone|telegraph|manufacturing|trading|supply|supplies|publishing|printing|brewing|baking|mining|lumber|paper|chemical|tobacco|insurance|investment|finance|mortgage|title|trust|freight|shipping|express|holding|holdings|equipment|tool|machine|watch|shoe|clothing|food|foods|coffee|tea|dairy|farm|farms|fruit|candy|paint|glass|iron|coal|hardware|furniture|music|record|film|book|media|news|tech|software|systems|products|industries|services|enterprises|group|brothers|bros|sons)\b)/i;

/**
 * d/b/a (doing business as) pattern — deliberately excludes "aka" / "a/k/a" which also apply to people.
 */
export const DBA_RE = /\b(d\/b\/a|doing\s+business\s+as|dba)\b/i;

/**
 * c/o (care of) pattern
 */
export const CARE_OF_RE = /\b(c\/o|care\s+of|attn:?|attention:?)\b/i;

/**
 * Check if text matches an institution phrase
 */
export function matchInstitutionPhrase(text: string): InstitutionPhrase | null {
  for (const phrase of INSTITUTION_PHRASES) {
    if (phrase.pattern.test(text)) {
      return phrase;
    }
  }
  return null;
}

/**
 * Check if text has weak organization keywords
 */
export function hasWeakOrgKeyword(text: string): boolean {
  return ORG_WEAK_KEYWORDS_RE.test(text);
}

/**
 * Match organization-like terminal nouns such as "Company", "Laboratories",
 * or "Institution". Requires at least one preceding word so bare generic tokens
 * like "Bank" or "Church" alone do not classify as organizations.
 */
export function matchTerminalOrganizationNoun(text: string): TerminalOrganizationNounMatch | null {
  const trimmed = text.trim();
  const match = trimmed.match(TERMINAL_ORG_NOUN_RE);
  if (match) {
    const raw = match[1].trim();
    const kind = raw.toLowerCase().replace(/\.$/, '');
    return { raw, kind };
  }

  const coMatch = trimmed.match(TERMINAL_UNPUNCTUATED_CO_RE);
  if (coMatch && ORG_CUE_BEFORE_CO_RE.test(coMatch[1])) {
    return { raw: coMatch[2], kind: 'co' };
  }

  return null;
}

/**
 * Check if text has d/b/a pattern
 */
export function hasDbaPattern(text: string): boolean {
  return DBA_RE.test(text);
}

/**
 * Check if text has c/o pattern
 */
export function hasCareOfPattern(text: string): boolean {
  return CARE_OF_RE.test(text);
}

/**
 * Extract d/b/a alternate name if present, cleanly stripping wrapping parentheses
 * (e.g., "Rocket Rentals (d/b/a Acme LLC)" -> primary: "Rocket Rentals", aka: "Acme LLC").
 */
export function extractDba(text: string): { primary: string; aka: string } | null {
  // Handle parenthesized d/b/a first: "Rocket Rentals (d/b/a Acme LLC)"
  const parenMatch = text.match(/^(.*?)\s*\(\s*(?:d\/b\/a|doing\s+business\s+as|dba)\s+([^)]+)\)\s*$/i);
  if (parenMatch) {
    const primary = parenMatch[1].trim();
    const aka = parenMatch[2].trim();
    if (primary && aka) return { primary, aka };
  }

  const match = text.match(DBA_RE);
  if (!match) return null;

  const idx = match.index!;
  const primary = text.slice(0, idx).replace(/[\s(]+$/, '').trim();
  const aka = text.slice(idx + match[0].length).replace(/[\s)]+$/, '').trim();

  if (primary && aka) {
    return { primary, aka };
  }
  return null;
}
