import type { PronounExtractionResult } from './types';
import { parsePronounSpec, looksLikePronouns } from './parser';

/**
 * Pattern matching any parenthetical (...) or bracketed [...] annotation in a name string.
 * Aligned with parseName() so both trailing and inline annotations and square brackets are supported.
 */
const ANNOTATION_RE = /\s*(?:\(([^()]+)\)|\[([^\[\]]+)\])/g;

/**
 * Extract pronouns from a name string if present.
 *
 * Looks for pronoun specifications in parentheses or square brackets anywhere in the name:
 * - "Alex Johnson (they/them)"
 * - "Alex Johnson [they/them]"
 * - "Alex (they/them) Johnson"
 * - "Alex Johnson (they/them) (billing)"
 *
 * Does NOT extract non-pronoun annotations:
 * - "John Smith (billing)" → not extracted
 * - "The Smith Family (cabin)" → not extracted
 */
export function extractPronouns(nameWithPronouns: string): PronounExtractionResult {
  if (!nameWithPronouns) {
    return { name: '' };
  }

  ANNOTATION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANNOTATION_RE.exec(nameWithPronouns)) !== null) {
    const rawSpec = (match[1] ?? match[2] ?? '').trim();
    if (!rawSpec || !looksLikePronouns(rawSpec)) {
      continue;
    }

    try {
      const pronouns = parsePronounSpec(rawSpec);
      const before = nameWithPronouns.slice(0, match.index);
      const after = nameWithPronouns.slice(match.index + match[0].length);
      const cleanedName = `${before} ${after}`.replace(/\s+/g, ' ').trim();
      return {
        name: cleanedName,
        pronouns,
        rawPronounSpec: rawSpec,
      };
    } catch {
      continue;
    }
  }

  return { name: nameWithPronouns };
}

/**
 * Check if a name string appears to contain pronouns.
 */
export function hasPronouns(name: string): boolean {
  if (!name) return false;

  ANNOTATION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANNOTATION_RE.exec(name)) !== null) {
    const rawSpec = (match[1] ?? match[2] ?? '').trim();
    if (rawSpec && looksLikePronouns(rawSpec)) {
      return true;
    }
  }
  return false;
}

/**
 * Use extracted or inferred pronouns to hint at gender.
 *
 * Maps pronoun sets to gender hints:
 * - he/him → 'male'
 * - she/her → 'female'
 * - they/them, mixed sets, neopronouns, invalid specs → 'unknown'
 */
export function pronounsToGenderHint(
  rawSpec: string
): 'male' | 'female' | 'unknown' {
  try {
    const set = parsePronounSpec(rawSpec || 'they');
    if (set.acceptedSets) return 'unknown';
    if (set.id === 'he') return 'male';
    if (set.id === 'she') return 'female';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}
