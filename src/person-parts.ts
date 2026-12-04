import type { ParsedName } from './types';
import { buildAffixTokens, lookupPrefixEntry } from './affixes';
import { extractQuotedNickname, isAllCaps, isNameLikeToken } from './normalize';
import { isParticle } from './data/particles';
import { looksLikePronouns, parsePronounSpec } from './pronouns/parser';
import { normalizeLocale } from './locale';

export const PERSON_HONORIFIC_RE = /^(mr|mrs|ms|miss|mx|dr|dra|prof|profa|sir|dame|rev|fr|rabbi|imam|pastor|judge|justice|capt|maj|col|gen|adm|sgt|lt|mme|mlle|sr|sra|srta)(?:\.\s*|\s+|$)/i;

const ATTACHED_PERIOD_HONORIFIC_RE = /^(mr|mrs|ms|mx|dr|dra|prof|profa|rev|fr|capt|maj|col|gen|adm|sgt|lt|mme|mlle|sr|sra|srta)\./i;
const FRENCH_ATTACHED_M_RE = /^m\./i;

const INITIAL_TOKEN_RE = /^[\p{Lu}]\.?$/u;

/**
 * Determine whether a name-like parenthetical value is an expanded given name (`fullGiven`)
 * rather than a nickname.
 *
 * Heuristic:
 * - If any preceding name token is an initial (e.g. "Thomas A. (Thomas Alva) Edison", "J. (John) Smith"),
 *   treat the parenthetical as `fullGiven`.
 * - If the parenthetical has 2+ tokens and its first word matches a preceding token
 *   (e.g. "Robert (Robert James) Jones"), treat it as `fullGiven`.
 * - Otherwise treat it as `nickname` (e.g. "Robert (Bob) Jones", "William (Bill) Henry Gates III").
 */
function looksLikeExpandedFullGiven(value: string, beforeText: string): boolean {
  const rawBefore = beforeText.trim().split(/\s+/).filter(Boolean);
  if (rawBefore.length === 0) return false;

  // Strip leading honorific tokens (e.g. "Mr." in "Mr. Thomas A. (Thomas Alva) Edison")
  const beforeTokens = extractPrefixes(rawBefore, {});
  if (beforeTokens.length === 0) return false;

  const valueTokens = value.split(/\s+/).filter(Boolean);
  if (valueTokens.length === 0) return false;

  // Case 1: Parenthetical expands initials in the preceding given/middle tokens
  // e.g. "Thomas A." -> "Thomas Alva", "J." -> "John", "H. G." -> "Herbert George"
  // Does NOT match "William H. (Bill) Gates" because "Bill" neither matches "William" nor expands "H."
  const hasInitialBefore = beforeTokens.some(t => INITIAL_TOKEN_RE.test(t));
  if (hasInitialBefore && valueTokens.length === beforeTokens.length) {
    const expandsAll = beforeTokens.every((bt, idx) => {
      const vt = valueTokens[idx];
      if (!vt) return false;
      if (INITIAL_TOKEN_RE.test(bt)) {
        const initChar = bt.replace(/\./g, '').toLowerCase();
        return vt.length > 1 && vt.toLowerCase().startsWith(initChar);
      }
      return bt.toLowerCase() === vt.toLowerCase();
    });
    if (expandsAll) return true;
  }

  // Case 2: Multi-token parenthetical starting with an existing non-initial given name
  // e.g. "Robert (Robert James) Jones"
  if (valueTokens.length >= 2) {
    const firstVal = valueTokens[0].toLowerCase();
    if (beforeTokens.some(t => !INITIAL_TOKEN_RE.test(t) && t.toLowerCase() === firstVal)) {
      return true;
    }
  }

  return false;
}

/**
 * Extract quoted nicknames and distinguish expanded names, parenthesized nicknames, pronouns, and notes.
 */
export function extractNickname(text: string, result: ParsedName): string {
  let workingText = text;

  // Extract quotes (nickname)
  const quoted = extractQuotedNickname(workingText);
  result.nickname = quoted.nickname;
  workingText = quoted.main;

  // Preserve notes separately instead of allowing them to replace the given name.
  const noteWords = /^(billing|shipping|home|work|office|cabin|legal|maiden|former|deceased|retired|inactive|accounts|accounts payable|department|sales|support|hq|main branch|personal|mobile|cell|fax)$/i;
  workingText = workingText.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, (_match, paren, bracket, offset: number) => {
    const value: string = (paren ?? bracket).trim();
    if (!value) return ' ';
    if (looksLikePronouns(value) && !result.pronouns) {
      result.pronouns = parsePronounSpec(value);
    } else if (!noteWords.test(value) &&
        value.split(/\s+/).every(t => isNameLikeToken(t) || isParticle(t))) {
      const beforeText = workingText.slice(0, offset);
      if (looksLikeExpandedFullGiven(value, beforeText) && !result.fullGiven) {
        result.fullGiven = value;
      } else if (!result.nickname) {
        result.nickname = value;
      } else if (!result.fullGiven) {
        result.fullGiven = value;
      } else {
        (result.annotations ??= []).push(value);
      }
    } else {
      (result.annotations ??= []).push(value);
    }
    return ' ';
  }).replace(/\s+/g, ' ').trim();

  return workingText;
}

/**
 * Extract suffixes and titles (right-to-left)
 */
export function extractSuffixes(text: string, result: ParsedName, locale: string = 'en'): string {
  let workingText = text;
  const suffixesFound: string[] = [];

  // First, identify all comma-separated parts from the end that are suffixes
  const parts = workingText.split(',');
  while (parts.length > 1) {
    const lastPart = parts[parts.length - 1].trim();
    const firstWordOfLast = lastPart.split(/\s+/)[0];

    if (
      looksLikeKnownOrHeuristicSuffix(firstWordOfLast, locale) ||
      looksLikeKnownOrHeuristicSuffix(lastPart, locale) ||
      looksLikeUnknownPostNominalChunk(lastPart) ||
      /\b(queen|king|consort)\b/i.test(lastPart)
    ) {
      suffixesFound.unshift(lastPart);
      parts.pop();
    } else {
      break;
    }
  }
  workingText = parts.join(',').trim();

  // Then check for space-separated suffixes at the end of the remaining text
  const spaceParts = workingText.split(/\s+/).filter(Boolean);
  const spaceSuffixes: string[] = [];
  const allCapsInput = isAllCaps(workingText);

  while (spaceParts.length > 1) {
    const lastWord = spaceParts[spaceParts.length - 1];
    // Remove trailing punctuation for suffix check
    const cleanWord = lastWord.replace(/[,]$/, '');
    const affix = buildAffixTokens(cleanWord, 'suffix', locale)?.[0];
    // Title-case words such as Ma and Duke can be surnames. Without a comma,
    // require abbreviation evidence or an unambiguous identity suffix.
    // In ALL-CAPS inputs (e.g. "JOHN MA", "JOHN DO"), require identity suffix, dotted form,
    // or a 3+ letter credential / 3+ tokens so 2-letter surnames aren't stripped.
    const identity = affix?.type === 'generational' || affix?.type === 'dynasticNumber';
    const hasDot = /[.]/.test(cleanWord);
    const lettersLen = cleanWord.replace(/[^\p{L}]/gu, '').length;
    const abbreviation = allCapsInput
      ? (hasDot || ((lettersLen >= 3 || spaceParts.length >= 3) && affix?.type !== 'other'))
      : (hasDot || /[A-Z].*[A-Z]/.test(cleanWord) ||
          cleanWord === affix?.canonicalShort?.replace(/\./g, ''));
    const contextualSuffix = affix?.type !== 'style' &&
      (identity || abbreviation || (spaceParts.length > 2 && cleanWord === cleanWord.toLowerCase()));
    if (looksLikeKnownOrHeuristicSuffix(cleanWord, locale) && contextualSuffix) {
      spaceSuffixes.unshift(lastWord);
      spaceParts.pop();
    } else {
      break;
    }
  }

  // Combine suffixes found, preserving order (space-separated ones come first in the original string)
  const allSuffixes = [...spaceSuffixes, ...suffixesFound];
  if (allSuffixes.length > 0) {
    result.suffix = allSuffixes.join(', ');
    workingText = spaceParts.join(' ').trim();
  }

  return workingText;
}

/**
 * Extract prefixes/salutations (left-to-right), respecting locale and ambiguous given-name guards.
 */
export function extractPrefixes(parts: string[], result: ParsedName, locale: string = 'en'): string[] {
  const lang = normalizeLocale(locale);
  const prefixesFound: string[] = [];

  if (parts.length > 0) {
    const attached = parts[0].match(ATTACHED_PERIOD_HONORIFIC_RE) ||
      (lang === 'fr' ? parts[0].match(FRENCH_ATTACHED_M_RE) : null);
    if (attached && attached[0].length < parts[0].length) {
      parts = [attached[0].trim(), parts[0].slice(attached[0].length), ...parts.slice(1)];
    } else {
      parts = [...parts];
    }
  }

  const looksLikePrefix = (value: string, remainingAfter: number): boolean => {
    const tokens = buildAffixTokens(value, 'prefix', lang);
    if (!tokens || tokens.length === 0 || !tokens.every(t => t.type !== 'other')) {
      return false;
    }
    // Ambiguous single-word titles that are also common given names (Dean, Earl, Duke, Major, Justice, Prince, etc.)
    // require at least 2 remaining name tokens when unpunctuated (so "Dean Martin" stays given+family,
    // while "Dean Robert Smith" and "Maj. Garrett" extract the title).
    if (!value.includes(' ') && !value.includes('.')) {
      const entry = lookupPrefixEntry(value, lang);
      const isAmbiguous = Boolean(
        entry?.ambiguousGiven ||
        entry?.ambiguousVariants?.includes(value.toLowerCase())
      );
      if (isAmbiguous && remainingAfter < 2) {
        return false;
      }
    }
    return true;
  };

  while (parts.length > 1) {
    let matchFound = false;

    // Try matching multi-word prefixes (up to 5 words), leaving at least 1 word for the actual name.
    for (let len = Math.min(parts.length - 1, 5); len >= 1; len--) {
      const candidate = parts.slice(0, len).join(' ');
      if (looksLikePrefix(candidate, parts.length - len)) {
        prefixesFound.push(candidate);
        parts.splice(0, len);
        matchFound = true;
        break;
      }
    }

    if (!matchFound) {
      break;
    }
  }

  if (prefixesFound.length > 0) {
    result.prefix = prefixesFound.join(' ');
  }

  return parts;
}

export function looksLikeKnownOrHeuristicSuffix(value: string, locale: string = 'en'): boolean {
  const tokens = buildAffixTokens(value, 'suffix', locale);
  return !!tokens && tokens.length > 0 && tokens.every(t => t.type !== 'other');
}

export function looksLikeUnknownPostNominalChunk(value: string): boolean {
  const v = value.trim().replace(/^[,;:\s]+/, '').replace(/[,;:\s]+$/, '');
  if (!v) return false;
  if (v.length > 18) return false;
  if (/\d/.test(v)) return false;
  if (PERSON_HONORIFIC_RE.test(v)) return false;
  if (/[^\p{L}.\-\s]/u.test(v)) return false;
  if (!/[.]/.test(v) && !/[A-Z]/.test(v)) return false;
  // Reject "Given M." or multi-word name phrases (title-case words of 3+ letters without dots)
  if (/^[A-Za-z]{2,}\s+[A-Z]\.$/.test(v)) return false;
  if (/\s/.test(v) && v.split(/\s+/).some(w => !w.includes('.') && /^[A-Z][a-z]{2,}$/.test(w))) return false;

  const lettersOnly = v
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.\-\s]/g, '');
  if (!/^[A-Za-z]+$/.test(lettersOnly)) return false;
  if (lettersOnly.length < 2 || lettersOnly.length > 10) return false;

  const upperCount = (lettersOnly.match(/[A-Z]/g) ?? []).length;
  if (!/[.]/.test(v) && upperCount / lettersOnly.length < 0.7) return false;

  return true;
}
