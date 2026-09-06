import type { PronounExtractionResult } from './types';
import { parsePronounSpec, looksLikePronouns } from './parser';


/**
 * Pattern for detecting pronouns in parentheses at the end of a name.
 * Matches: (he/him), (she/her), (they/them), etc.
 */
const PRONOUN_SUFFIX_RE = /\s*\(([^)]+)\)\s*$/;

/**
 * Extract pronouns from a name string if present.
 *
 * Looks for pronoun specifications in parentheses at the end of names:
 * - "Alex Johnson (they/them)"
 * - "Sam Smith (he/his)"
 * - "Jordan Lee (she/her/hers)"
 *
 * Does NOT extract non-pronoun parentheticals:
 * - "John Smith (billing)" → not extracted
 * - "The Smith Family (cabin)" → not extracted
 *
 * @param nameWithPronouns - The name string potentially containing pronouns
 * @returns Object with cleaned name and optional pronouns
 *
 * @example
 * ```typescript
 * extractPronouns('Alex Johnson (they/them)');
 * // { name: 'Alex Johnson', pronouns: {...}, rawPronounSpec: 'they/them' }
 *
 * extractPronouns('John Smith (billing)');
 * // { name: 'John Smith (billing)' } - not extracted
 *
 * extractPronouns('Jane Doe');
 * // { name: 'Jane Doe' } - no pronouns found
 * ```
 */
export function extractPronouns(nameWithPronouns: string): PronounExtractionResult {
  if (!nameWithPronouns) {
    return { name: '' };
  }

  const match = nameWithPronouns.match(PRONOUN_SUFFIX_RE);

  if (!match) {
    return { name: nameWithPronouns };
  }

  const rawSpec = match[1].trim();
  const potentialName = nameWithPronouns.slice(0, match.index!).trim();

  // Check if it looks like pronouns
  if (!looksLikePronouns(rawSpec)) {
    return { name: nameWithPronouns };
  }

  // Try to parse as pronouns
  try {
    const pronouns = parsePronounSpec(rawSpec);
    return {
      name: potentialName,
      pronouns,
      rawPronounSpec: rawSpec,
    };
  } catch {
    // Failed to parse - treat as non-pronoun parenthetical
    return { name: nameWithPronouns };
  }
}

/**
 * Check if a name string appears to contain pronouns.
 *
 * Useful for conditional logic without extracting.
 *
 * @param name - The name string to check
 * @returns true if the name appears to contain pronouns
 */
export function hasPronouns(name: string): boolean {
  if (!name) return false;

  const match = name.match(PRONOUN_SUFFIX_RE);
  if (!match) return false;

  return looksLikePronouns(match[1]);
}

/**
 * Use extracted or inferred pronouns to hint at gender.
 *
 * Maps pronoun sets to gender hints:
 * - he/him → 'male'
 * - she/her → 'female'
 * - they/them, neopronouns → 'unknown'
 * - name-only, any → 'unknown'
 *
 * @param rawSpec - The raw pronoun spec string
 * @returns Gender hint or 'unknown'
 */
export function pronounsToGenderHint(
  rawSpec: string
): 'male' | 'female' | 'unknown' {
  const set = parsePronounSpec(rawSpec || 'they');
  if (set.acceptedSets) return 'unknown';
  if (set.id === 'he') return 'male';
  if (set.id === 'she') return 'female';
  return 'unknown';
}
