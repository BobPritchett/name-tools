import { matchLeadingFamilyParticle } from './data/particles';
import { buildAffixTokens } from './affixes';
import { extractAngleBrackets, hasAtSymbol, normalizeInput } from './normalize';
import { ParsedName, ParsedNameEntity, ParseOptions, PersonName as PersonNameEntity } from './types';
import { classifyName } from './classifier';
import { detectPerson, buildPersonEntity } from './detectors/person';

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
 * Parse a full name string into its component parts using the unified person parser
 * and convert to the legacy `ParsedName` structure (used by `formatName` for string inputs).
 *
 * Unlike `entityToLegacy(parseName(input))`, string calls retain the legacy compact-display
 * policy (`ambiguousMiddleOrFamily` is omitted) while sharing the exact same particle,
 * prefix, suffix, nickname, reversed-name, and locale parsing logic.
 */
export function parsePersonName(fullName: string, options?: ParseOptions): ParsedName {
  if (!fullName || typeof fullName !== 'string' || !fullName.trim()) {
    throw new Error('Invalid name: expected non-empty string');
  }

  let normalized = normalizeInput(fullName);
  const angleBracketResult = extractAngleBrackets(normalized);
  if (angleBracketResult && hasAtSymbol(angleBracketResult.bracket) && angleBracketResult.display) {
    normalized = angleBracketResult.display;
  }

  const locale = options?.locale ?? 'en';
  const detected = detectPerson(normalized, options);
  if (!detected.isPerson || !detected.entity || (!detected.entity.given && !detected.entity.family)) {
    throw new Error('Invalid name: no name parts found after parsing');
  }

  const entity = buildPersonEntity(detected, fullName, normalized, locale);
  return personToLegacyInternal(entity, false);
}

function finalizeParsedName(result: ParsedName, locale: string = 'en'): ParsedName {
  result.prefixTokens = buildAffixTokens(result.prefix, 'prefix', locale);
  result.suffixTokens = buildAffixTokens(result.suffix, 'suffix', locale);
  deriveFamilyParticle(result, locale);
  derivePreferredGiven(result);
  deriveSortHelpers(result);

  return result;
}

function deriveFamilyParticle(result: ParsedName, locale: string = 'en'): void {
  const last = result.last?.trim();
  if (!last) return;

  const words = last.split(/\s+/).filter(Boolean);
  const matched = matchLeadingFamilyParticle(words, locale);
  if (!matched) return;

  result.familyParticle = matched.particle;
  result.familyParts = matched.remainder;
  result.familyParticleBehavior = 'localeDefault';
}

function derivePreferredGiven(result: ParsedName): void {
  if (result.preferredGiven) return;
  const nick = result.nickname?.trim();
  if (!nick) return;
  result.preferredGiven = nick.replace(/^["'(\[]+/, '').replace(/["')\]]+$/, '').trim() || undefined;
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
 */
export function getFirstName(fullName: string, options?: ParseOptions): string | undefined {
  return parsePersonName(fullName, options).first;
}

/**
 * Extract last name from a full name
 */
export function getLastName(fullName: string, options?: ParseOptions): string | undefined {
  return parsePersonName(fullName, options).last;
}

/**
 * Extract nickname from a full name
 */
export function getNickname(fullName: string, options?: ParseOptions): string | undefined {
  return parsePersonName(fullName, options).nickname;
}

function personToLegacyInternal(person: PersonNameEntity, preserveAmbiguity: boolean): ParsedName {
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
  if (preserveAmbiguity && person.meta.warningCodes?.includes('AMBIGUOUS_MIDDLE_OR_FAMILY')) {
    result.ambiguousMiddleOrFamily = true;
  }

  return finalizeParsedName(result, person.meta.locale ?? 'en');
}

/**
 * Convert a ParsedNameEntity to a ParsedName (legacy format).
 * Useful for formatName compatibility when working with the entity API.
 */
export function entityToLegacy(entity: ParsedNameEntity): ParsedName | null {
  if (entity.kind !== 'person') {
    return null;
  }
  return personToLegacyInternal(entity as PersonNameEntity, true);
}
