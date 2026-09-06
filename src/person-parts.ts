import type { ParsedName } from './types';
import { buildAffixTokens } from './affixes';
import { extractQuotedNickname, isNameLikeToken } from './normalize';
import { isParticle } from './data/particles';
import { looksLikePronouns, parsePronounSpec } from './pronouns/parser';

export const PERSON_HONORIFIC_RE = /^(mr|mrs|ms|miss|mx|dr|prof|sir|dame|rev|fr|rabbi|imam|pastor|judge|justice|capt|maj|col|gen|adm|sgt|lt)(?:\.\s*|\s+|$)/i;

/**
 * Extract quoted nicknames and distinguish expanded names, pronouns, and notes.
 */
export function extractNickname(text: string, result: ParsedName): string {
  let workingText = text;

  // Extract quotes (nickname)
  const quoted = extractQuotedNickname(workingText);
  result.nickname = quoted.nickname;
  workingText = quoted.main;

  // Preserve notes separately instead of allowing them to replace the given name.
  const noteWords = /^(billing|shipping|home|work|office|cabin|legal|maiden|former|deceased|retired|inactive|accounts|department|sales|support)$/i;
  workingText = workingText.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, (_, paren, bracket) => {
    const value: string = (paren ?? bracket).trim();
    if (!value) return ' ';
    if (looksLikePronouns(value) && !result.pronouns) {
      result.pronouns = parsePronounSpec(value);
    } else if (!result.fullGiven && !noteWords.test(value) &&
        value.split(/\s+/).every(t => isNameLikeToken(t) || isParticle(t))) {
      result.fullGiven = value;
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
export function extractSuffixes(text: string, result: ParsedName): string {
  let workingText = text;
  const suffixesFound: string[] = [];

  // First, identify all comma-separated parts from the end that are suffixes
  const parts = workingText.split(',');
  while (parts.length > 1) {
    const lastPart = parts[parts.length - 1].trim();
    const firstWordOfLast = lastPart.split(/\s+/)[0];

    if (
      looksLikeKnownOrHeuristicSuffix(firstWordOfLast) ||
      looksLikeKnownOrHeuristicSuffix(lastPart) ||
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
  const spaceParts = workingText.split(/\s+/);
  const spaceSuffixes: string[] = [];

  while (spaceParts.length > 1) {
    const lastWord = spaceParts[spaceParts.length - 1];
    // Remove trailing punctuation for suffix check
    const cleanWord = lastWord.replace(/[,]$/, '');
    const affix = buildAffixTokens(cleanWord, 'suffix')?.[0];
    // Title-case words such as Ma and Duke can be surnames. Without a comma,
    // require abbreviation evidence or an unambiguous identity suffix.
    const identity = affix?.type === 'generational' || affix?.type === 'dynasticNumber';
    const abbreviation = /[.]/.test(cleanWord) || /[A-Z].*[A-Z]/.test(cleanWord) ||
      cleanWord === affix?.canonicalShort?.replace(/\./g, '');
    const contextualSuffix = affix?.type !== 'style' &&
      (identity || abbreviation || spaceParts.length > 2 && cleanWord === cleanWord.toLowerCase());
    if (looksLikeKnownOrHeuristicSuffix(cleanWord) && contextualSuffix) {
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
 * Extract prefixes/salutations (left-to-right)
 */
export function extractPrefixes(parts: string[], result: ParsedName): string[] {
  const prefixesFound: string[] = [];
  const attachedPrefix = parts[0]?.match(PERSON_HONORIFIC_RE);
  if (attachedPrefix && attachedPrefix[0].length < parts[0].length) {
    parts = [attachedPrefix[0].trim(), parts[0].slice(attachedPrefix[0].length), ...parts.slice(1)];
  }

  const looksLikePrefix = (value: string): boolean => {
    const tokens = buildAffixTokens(value, 'prefix');
    return !!tokens && tokens.length > 0 && tokens.every(t => t.type !== 'other');
  };

  while (parts.length > 1) {
    let matchFound = false;

    // Try matching multi-word prefixes (up to 5 words)
    // We check longer matches first to avoid greedy matching of single words
    // We must leave at least one part for the actual name (parts.length - 1)
    for (let len = Math.min(parts.length - 1, 5); len >= 1; len--) {
      const candidate = parts.slice(0, len).join(' ');
      if (looksLikePrefix(candidate)) {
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

export function looksLikeKnownOrHeuristicSuffix(value: string): boolean {
  const tokens = buildAffixTokens(value, 'suffix');
  // For extraction, accept anything we can classify as a known/heuristic suffix.
  // Unknown credentials are handled separately via comma-tail heuristic.
  return !!tokens && tokens.length > 0 && tokens.some(t => t.type !== 'other');
}

export function looksLikeUnknownPostNominalChunk(value: string): boolean {
  // Heuristic (comma-tail only): tolerate unknown degrees/certs without incorrectly swallowing locations.
  // We require:
  // - short, mostly-uppercase alphabetic token(s)
  // - optional periods/hyphens/spaces
  // - no digits
  const v = value.trim().replace(/^[,;:\s]+/, '').replace(/[,;:\s]+$/, '');
  if (!v) return false;
  if (v.length > 18) return false;
  if (/\d/.test(v)) return false;
  // allow only letters (unicode), periods, hyphens, spaces
  if (/[^\p{L}.\-\s]/u.test(v)) return false;
  // must have either explicit abbreviation punctuation or uppercase signal
  if (!/[.]/.test(v) && !/[A-Z]/.test(v)) return false;

  const lettersOnly = v
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.\-\s]/g, '');
  if (!/^[A-Za-z]+$/.test(lettersOnly)) return false;
  if (lettersOnly.length < 2 || lettersOnly.length > 10) return false;

  const upperCount = (lettersOnly.match(/[A-Z]/g) ?? []).length;
  // if no periods, require mostly uppercase (avoid "London")
  if (!/[.]/.test(v) && upperCount / lettersOnly.length < 0.7) return false;

  return true;
}
