import { isInList } from './utils';
import { getLocaleProfile } from '../locale';

/**
 * Surname particles from various languages.
 * These words typically indicate the start of a surname and should be kept with the last name.
 */

// Dutch / Flemish / German
const DUTCH_GERMAN = [
  'van', 'von', 'der', 'den', 'de', 'het', "'t", 't',
  'ten', 'ter', 'te', 'zu', 'und', 'vom', 'am', 'im',
  'op', 'aan', 'uit', 'voor', 'in',
  'von und zu',
];

// Romance (French, Italian, Spanish, Portuguese)
const ROMANCE = [
  'la', 'le', 'lo', 'li', 'il', 'el', 'al',
  "d'", "de'", "l'", 'del', 'della', 'dello', 'degli', 'dei', 'delle',
  'dal', 'dalla', 'dallo', 'dagli', 'dai', 'dalle',
  'do', 'du', 'des', 'dos', 'das', 'da', 'di',
  'e', 'y', 'i', // Conjunctions (Spanish/Italian/Catalan)
];

// Celtic (Irish, Scottish, Welsh)
const CELTIC = [
  'mac', 'mc', 'mhic', 'mic', "o'", 'ua', 'ap', 'ab', 'ni', 'ní', 'ó', 'nic',
];

// Scandinavian
const SCANDINAVIAN = [
  'af', 'av',
];

// Arabic / Hebrew
const SEMITIC = [
  'bin', 'ibn', 'bint', 'abu', 'ben', 'bat', 'bar',
];

/**
 * Combined, de-duplicated list of all particles.
 */
export const PARTICLES: readonly string[] = Array.from(new Set([
  ...DUTCH_GERMAN,
  ...ROMANCE,
  ...CELTIC,
  ...SCANDINAVIAN,
  ...SEMITIC,
]));

/**
 * Multi-word particles that should be kept together (longest first).
 */
export const MULTI_WORD_PARTICLES = [
  'von und zu',
  'van het',
  "van 't",
  'van der',
  'van den',
  'van de',
  'von der',
  'von dem',
  'von den',
  'op de',
  'op den',
  'op ten',
  'in \'t',
  'aan de',
  'de la',
  "de l'",
  'de los',
  'de las',
  'de le',
  'da la',
] as const;

/**
 * Particles that frequently collide with common given/middle/family names when capitalized
 * (e.g., "John Al Smith", "Mary Li Chen", "John Do Kim").
 * In unpunctuated interior positions, these only act as surname particles when lowercase
 * (or when part of a multi-word particle such as "de La" / "de Los").
 */
const LOWERCASE_PREFERRED_PARTICLES = new Set([
  'li', 'do', 'am', 'im', 'te', 't',
  'in', 'op', 'aan', 'uit', 'voor', 'ab', 'ap', 'ni',
  'ben', 'bar', 'bat', 'e', 'y', 'i', 'ua',
]);

/**
 * Check if a string is a known surname particle.
 */
export function isParticle(str: string): boolean {
  // Initials retain their punctuation and case; E., I., T. are not particles.
  if (/^\p{L}\.$/u.test(str) || /^\p{Lu}$/u.test(str)) return false;
  return isInList(PARTICLES, str);
}

/**
 * Context-aware particle check for scanning surname boundaries inside forward names.
 * Rejects high-collision capitalized tokens like "Al", "Li", "Do", "Ben" unless they
 * are lowercase or part of a preceding particle chain (e.g., "de La Fontaine").
 */
export function isSurnameBoundaryParticle(word: string, hasAdjacentParticle: boolean = false): boolean {
  if (!isParticle(word)) return false;
  const lower = word.toLowerCase().replace(/\./g, '').trim();
  if (LOWERCASE_PREFERRED_PARTICLES.has(lower)) {
    const isLowercase = word === word.toLowerCase();
    // Allow capitalized "La" / "Los" / "Las" / "Le" when adjacent to another particle (e.g., "de La Fontaine")
    if (isLowercase) return true;
    if (hasAdjacentParticle && /^(la|le|lo|los|las|der|den|de|het)$/i.test(lower)) return true;
    return false;
  }
  return true;
}

/**
 * Check if a sequence of words starts with a known multi-word particle.
 * Returns the matched canonical (lowercase) multi-word particle or null.
 */
export function isMultiWordParticle(words: string[]): string | null {
  const combined = words.join(' ').toLowerCase();

  for (const particle of MULTI_WORD_PARTICLES) {
    if (combined === particle || combined.startsWith(particle + ' ')) {
      return particle;
    }
  }

  return null;
}

/**
 * Match the leading particle phrase (preserving original casing) at the start of a family name.
 * Used as the single source of truth for both `deriveFamilyParticle()` and `particleFiling: 'ignoreLeading'`.
 */
export function matchLeadingFamilyParticle(
  familyWords: string[],
  locale?: string | string[]
): { particle: string; remainder: string[]; shouldIgnoreInFiling: boolean } | null {
  if (familyWords.length < 2) return null;

  const profile = getLocaleProfile(locale);
  const lowerWords = familyWords.map(w => w.toLowerCase());

  // 1. Check multi-word particles (longest first)
  for (const phrase of MULTI_WORD_PARTICLES) {
    const pWords = phrase.split(' ');
    if (pWords.length >= familyWords.length) continue;
    if (pWords.every((pw, idx) => lowerWords[idx] === pw)) {
      const particle = familyWords.slice(0, pWords.length).join(' ');
      const remainder = familyWords.slice(pWords.length);
      const shouldIgnoreInFiling = !profile.retainedFilingParticles?.has(phrase);
      return { particle, remainder, shouldIgnoreInFiling };
    }
  }

  // 2. Check consecutive single-word particles (at least 1 core surname token must remain)
  let count = 0;
  while (count < familyWords.length - 1 && isParticle(familyWords[count])) {
    count++;
  }
  if (count > 0) {
    const particle = familyWords.slice(0, count).join(' ');
    const remainder = familyWords.slice(count);
    const particleLower = particle.toLowerCase();
    const shouldIgnoreInFiling = !profile.retainedFilingParticles?.has(particleLower);
    return { particle, remainder, shouldIgnoreInFiling };
  }

  return null;
}
