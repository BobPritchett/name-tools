/**
 * Input normalization utilities for name parsing
 */

/** Well-known 1&1 uppercase brand/business acronyms that should stay unspaced. */
const TIGHT_BRAND_AMPERSANDS = new Set([
  'H&M', 'P&G', 'S&P', 'R&D', 'Q&A', 'B&B', 'M&A', 'D&B', 'L&G', 'C&A', 'A&W', 'A&E', 'M&S',
]);

/**
 * Normalize input string for classification:
 * - Unicode NFC normalization & trim
 * - Collapse repeated whitespace
 * - Normalize quotes and apostrophes
 * - Normalize connector spacing (& and +) without breaking brand acronyms (AT&T, H&M) or emails (a+b@x.com)
 * - Preserve case
 */
export function normalizeInput(raw: string): string {
  if (!raw) return '';

  let s = raw.normalize('NFC').trim();

  // Collapse whitespace
  s = s.replace(/\s+/g, ' ');

  // Normalize fancy quotes to standard
  s = s.replace(/[\u201c\u201d]/g, '"');
  s = s.replace(/[\u2018\u2019\u02bc]/g, "'");

  // Normalize connector spacing (&) while preserving tight brand acronyms (AT&T, S&P, H&M, P&G)
  // without breaking 1-letter initial couples like "J&M Smith".
  s = s.replace(/(\S*)(\s*)&(\s*)(\S*)/g, (match, left: string, spL: string, spR: string, right: string) => {
    if (!spL && !spR && /^[A-Z]{1,2}$/.test(left) && /^[A-Z]{1,2}$/.test(right)) {
      if (left.length === 2 || right.length === 2 || TIGHT_BRAND_AMPERSANDS.has(match)) {
        return match;
      }
    }
    return `${left} & ${right}`;
  });

  // Normalize connector spacing (+) only outside email/handle tokens containing '@'
  s = s.split(' ').map(token => {
    if (token.includes('@')) return token;
    return token.replace(/\+/g, ' + ');
  }).join(' ');

  // Collapse any double spaces introduced above
  s = s.replace(/\s+/g, ' ').trim();

  // Remove trailing commas/spaces
  s = s.replace(/[,\s]+$/g, '');

  return s;
}

/** Match paired nickname quotes, excluding apostrophes inside name tokens. */
export function extractQuotedNickname(text: string): { main: string; nickname?: string } {
  const match = text.match(/(?:^|\s)(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')(?=$|[\s,])/u);
  if (!match) return { main: text };
  return {
    main: text.replace(match[0], ' ').replace(/\s+/g, ' ').trim(),
    nickname: (match[1] ?? match[2]).replace(/\\(.)/g, '$1').trim() || undefined,
  };
}

/**
 * Tokenize a string into words
 */
export function tokenize(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/**
 * Check if a token looks like a capitalized name token.
 * Matches:
 * - Full names: "John", "Mary", "O'Brien", "Smith-Jones", "Émile", "王"
 * - Initials: "J", "J.", "M.", "J.F."
 */
export function isNameLikeToken(token: string): boolean {
  // Single letter initial (with optional period) or multiple initials (e.g. J.F. or J.F)
  if (/^([\p{Lu}]\.)+$/u.test(token) || /^([\p{Lu}]\.?)+$/u.test(token)) return true;
  // Name token starting with uppercase/titlecase/other-letter (uncase scripts like CJK/Arabic),
  // allowing internal capitals (DeBartolo, MacDonald) and hyphens/apostrophes (O'Brien, Smith-Jones)
  return /^[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}]*(?:['-][\p{L}\p{M}]+)*$/u.test(token);
}

/**
 * Check if a token is a cased all-uppercase word (at least 2 letters, e.g. "DUPONT").
 */
export function isAllCapsWord(token: string): boolean {
  const letters = token.replace(/[^\p{L}]/gu, '');
  return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/**
 * Check if a token is a cased title/mixed-case word (has at least one lowercase letter).
 */
export function isMixedCaseWord(token: string): boolean {
  const letters = token.replace(/[^\p{L}]/gu, '');
  return letters.length >= 2 && letters !== letters.toUpperCase() && letters !== letters.toLowerCase();
}

/**
 * Remove balanced parenthetical/bracketed annotations for non-destructive classification checks.
 */
export function stripAnnotationsForClassification(text: string): string {
  return text
    .replace(/\s*\([^()]*\)\s*/g, ' ')
    .replace(/\s*\[[^\[\]]*\]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip trailing care-of / attention clauses ("c/o John Smith", "Attn: Billing", ", Care of Jane Doe")
 * without matching ordinary company names like "Home Care of America LLC" or "Center for Attention Deficit Disorders Inc".
 */
export function stripCareOfClause(text: string): { main: string; careOf?: string } {
  const match = text.match(/(?:,\s*(?:c\/o|care\s+of:?|attn\.?:?|attention:?)|\s+(?:c\/o|attn\.?:|care\s+of:|attention:))\s+(.+)$/i);
  if (!match) return { main: text };
  const main = text.slice(0, match.index!).replace(/[,\s]+$/, '').trim();
  if (!main) return { main: text };
  return { main, careOf: match[1].trim() };
}

/**
 * Check if text is all uppercase (Unicode-aware; ignores uncased scripts like CJK/Arabic).
 */
export function isAllCaps(text: string): boolean {
  const letters = text.replace(/[^\p{L}]/gu, '');
  return letters.length > 0 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/**
 * Check if text contains an @ symbol (email/handle indicator)
 */
export function hasAtSymbol(text: string): boolean {
  return text.includes('@');
}

/**
 * Extract angle bracket content: "John Doe <john@example.com>" -> { display: "John Doe", bracket: "john@example.com" }
 */
export function extractAngleBrackets(text: string): { display: string; bracket: string } | null {
  const match = text.match(/^(.*?)\s*<([^>]+)>\s*$/);
  if (match) {
    return { display: match[1].trim(), bracket: match[2].trim() };
  }
  return null;
}

/**
 * Check if text starts with "The " (case-insensitive)
 */
export function startsWithThe(text: string): boolean {
  return /^the\s+/i.test(text);
}

/**
 * Remove leading "The " if present
 */
export function stripLeadingThe(text: string): string {
  return text.replace(/^the\s+/i, '');
}

/**
 * Check if a single surname token ends with a plural surname pattern (Smiths, Joneses, Foxes, Garcías, Müllers).
 */
export function hasPluralSurnameEnding(text: string): boolean {
  return /[\p{Lu}\p{Lt}][\p{L}\p{M}'-]+(?:s|es)\s*$/iu.test(text);
}
