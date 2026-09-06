import { isParticle } from './data/particles';
import { isCommonSurname, isCommonFirstName } from './data/surnames';
import { buildAffixTokens } from './affixes';
import { extractNickname, extractSuffixes, extractPrefixes } from './person-parts';
import { normalizeInput } from './normalize';
import { ParsedName, ParsedNameEntity, ParseOptions, PersonName as PersonNameEntity } from './types';
import { classifyName, isPerson } from './classifier';

/**
 * Parse a name string into a classified entity
 *
 * This is the main entry point for name parsing. It classifies the input as:
 * - person: Individual human name
 * - organization: Company, institution, trust, etc.
 * - family: Family or household (e.g., "The Smith Family")
 * - compound: Multiple people (e.g., "Bob & Mary Smith")
 * - unknown: Could not be classified
 * - rejected: Strict mode rejection
 *
 * @param input - The name string to parse
 * @param options - Parsing options
 * @returns Classified entity with metadata
 */
export function parseName(input: string, options?: ParseOptions): ParsedNameEntity {
  return classifyName(input, options);
}

/**
 * Parse a full name string into its component parts using international name parsing rules
 * (Legacy function for internal use by formatName)
 *
 * Supports:
 * - Surname particles (van, von, de, da, etc.)
 * - Compound surnames (García Márquez)
 * - Nicknames in quotes or parentheses
 * - Complex suffixes and titles
 *
 * @param fullName - The full name to parse
 * @returns Object containing parsed name components
 * @internal
 */
export function parsePersonName(fullName: string): ParsedName {
  if (!fullName || typeof fullName !== 'string') {
    throw new Error('Invalid name: expected non-empty string');
  }

  const classified = classifyName(fullName, { strictKind: 'person' });
  if (isPerson(classified) && classified.reversed) {
    const legacy = entityToLegacy(classified);
    if (legacy) {
      return legacy;
    }
  }

  let text = isPerson(classified) ? classified.meta.normalized : normalizeInput(fullName);
  const result: ParsedName = {};

  // Step 1: Extract nicknames
  text = extractNickname(text, result);

  // Step 2: Extract suffixes
  text = extractSuffixes(text, result);

  // Step 3: Extract prefixes
  let parts = text.split(/\s+/);
  parts = extractPrefixes(parts, result);

  // Step 4: Determine surname boundary and assign parts
  assignNameParts(parts, result);

  if (!result.first && !result.last) {
    throw new Error('Invalid name: no name parts found after parsing');
  }

  finalizeParsedName(result);

  return result;
}

function finalizeParsedName(result: ParsedName): ParsedName {
  result.prefixTokens = buildAffixTokens(result.prefix, 'prefix');
  result.suffixTokens = buildAffixTokens(result.suffix, 'suffix');
  deriveFamilyParticle(result);
  derivePreferredGiven(result);
  deriveSortHelpers(result);

  return result;
}

/**
 * Determine surname boundary using the "Golden Rule" algorithm and assign name parts
 */
function assignNameParts(parts: string[], result: ParsedName): void {
  if (parts.length === 0) return;

  if (parts.length === 1) {
    result.first = parts[0];
    return;
  }

  // Default: last word is surname
  let surnameStartIndex = parts.length - 1;

  // Scan backward from second-to-last word to find the boundary
  for (let i = parts.length - 2; i >= 0; i--) {
    const word = parts[i];

    // Case A: Particle (van, von, de, da, af, y, etc.)
    if (isParticle(word)) {
      surnameStartIndex = i;
      continue; // Keep going left for multi-word particles
    }

    // Case B: Compound Surname Heuristic
    if (isCommonSurname(word) && !isCommonFirstName(word) && i > 0) {
      surnameStartIndex = i;
      continue;
    }

    break;
  }

  // Assign parts
  if (surnameStartIndex === 0) {
    // If it starts at 0 and we have multiple parts, it's likely just a last name (e.g. "van Gogh")
    result.last = parts.join(' ');
  } else {
    // Normal case: everything before surnameStartIndex is first/middle
    result.first = parts[0];
    if (surnameStartIndex > 1) {
      result.middle = parts.slice(1, surnameStartIndex).join(' ');
    }
    result.last = parts.slice(surnameStartIndex).join(' ');
  }
}

const FAMILY_PARTICLE_PHRASES = [
  // multi-word (check first)
  'de la',
  'de los',
  'de las',
  'van der',
  'van den',
  'van de',
  // single-word
  'de',
  'del',
  'da',
  'dos',
  'di',
  'van',
  'von',
  'al',
  'el',
  'bin',
  'ibn',
] as const;

function deriveFamilyParticle(result: ParsedName): void {
  const last = result.last?.trim();
  if (!last) return;

  const words = last.split(/\s+/).filter(Boolean);
  if (words.length < 2) return;

  const lowerWords = words.map(w => w.toLowerCase());

  // Try longest particle phrases first
  const candidates = [...FAMILY_PARTICLE_PHRASES].sort((a, b) => b.split(' ').length - a.split(' ').length);
  for (const phrase of candidates) {
    const pWords = phrase.split(' ');
    if (pWords.length >= words.length) continue;

    const matches = pWords.every((pw, idx) => lowerWords[idx] === pw);
    if (!matches) continue;

    const particleOriginal = words.slice(0, pWords.length).join(' ');
    const remainderWords = words.slice(pWords.length);
    if (remainderWords.length === 0) return;

    result.familyParticle = particleOriginal;
    result.familyParts = remainderWords;
    result.familyParticleBehavior = 'localeDefault';
    return;
  }
}

function derivePreferredGiven(result: ParsedName): void {
  if (result.preferredGiven) return;
  const nick = result.nickname?.trim();
  if (!nick) return;
  result.preferredGiven = nick.replace(/^[\"'\(\[]+/, '').replace(/[\"'\)\]]+$/, '').trim() || undefined;
}

function deriveSortHelpers(result: ParsedName): void {
  const last = result.last?.trim();
  const first = result.first?.trim();
  const middle = result.middle?.trim();

  let display = '';
  if (last && first) {
    display = `${last}, ${first}${middle ? ` ${middle}` : ''}`;
  } else if (last) {
    display = last;
  } else if (first) {
    display = `${first}${middle ? ` ${middle}` : ''}`;
  }

  // Include generational/dynastic suffixes (identity-like) in sort display, exclude credentials by default.
  const identitySuffix = result.suffixTokens
    ?.filter(t => t.type === 'generational' || t.type === 'dynasticNumber')
    .map(t => t.value)
    .filter(Boolean)
    .join(', ');
  if (display && identitySuffix) {
    display = `${display}, ${identitySuffix}`;
  }

  if (!display) return;

  const key = display
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  result.sort = { display, key };
}

/**
 * Extract first name from a full name
 * Uses the legacy person parser for compatibility
 */
export function getFirstName(fullName: string): string | undefined {
  return parsePersonName(fullName).first;
}

/**
 * Extract last name from a full name
 * Uses the legacy person parser for compatibility
 */
export function getLastName(fullName: string): string | undefined {
  return parsePersonName(fullName).last;
}

/**
 * Extract nickname from a full name
 * Uses the legacy person parser for compatibility
 */
export function getNickname(fullName: string): string | undefined {
  return parsePersonName(fullName).nickname;
}

/**
 * Convert a ParsedNameEntity to a ParsedName (legacy format)
 * Useful for formatName compatibility when working with new API
 */
export function entityToLegacy(entity: ParsedNameEntity): ParsedName | null {
  if (entity.kind !== 'person') {
    return null;
  }

  const person = entity as PersonNameEntity;
  const result: ParsedName = {};

  if (person.honorific) result.prefix = person.honorific;
  if (person.given) result.first = person.given;
  if (person.fullGiven) result.fullGiven = person.fullGiven;
  if (person.pronouns) result.pronouns = person.pronouns;
  if (person.annotations) result.annotations = person.annotations;
  if (person.middle) result.middle = person.middle;
  if (person.additionalGiven) result.additionalGiven = person.additionalGiven;
  if (person.family) result.last = person.family;
  if (person.familyParts) result.familyParts = person.familyParts;
  if (person.suffix) result.suffix = person.suffix;
  if (person.nickname) result.nickname = person.nickname;
  if (person.tokens) result.tokens = person.tokens;
  if (person.meta.warningCodes?.includes('AMBIGUOUS_MIDDLE_OR_FAMILY')) {
    result.ambiguousMiddleOrFamily = true;
  }

  return finalizeParsedName(result);
}
