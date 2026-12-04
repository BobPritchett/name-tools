/**
 * Main classifier orchestrator
 * Implements the classification priority: Organization > Compound > Family > Person > Unknown
 */

import type {
  ParsedNameEntity,
  ParseOptions,
  UnknownName,
  RejectedName,
  ReasonCode,
  ParseMeta,
  NameKind,
} from './types';
import {
  normalizeInput,
  hasAtSymbol,
  isAllCaps,
  extractAngleBrackets,
  startsWithThe,
  stripAnnotationsForClassification,
  stripCareOfClause,
  tokenize,
} from './normalize';
import { detectOrganization, buildOrganizationEntity } from './detectors/organization';
import { detectCompound, buildCompoundEntity } from './detectors/compound';
import { detectFamily, buildFamilyEntity } from './detectors/family';
import { detectPerson, buildPersonEntity } from './detectors/person';
import { extractPrefixes } from './person-parts';

/**
 * Bare generic org/family words that should classify as `unknown` rather than `person`/`organization`/`family`.
 */
const BARE_GENERIC_TOKENS = new Set([
  'trust', 'bank', 'inc', 'llc', 'llp', 'lp', 'ltd', 'corp', 'plc', 'gmbh',
  'company', 'corporation', 'incorporated', 'limited', 'foundation',
  'family', 'household', 'famille', 'familia',
  'school', 'church', 'hospital', 'university', 'college', 'press', 'department',
]);

/**
 * Classify a name string into an entity type.
 * Priority order:
 * 1. Organization (legal suffixes, institution phrases override everything)
 * 2. Compound (& / and / + / et / y / e connectors with name-like tokens)
 * 3. Family/Household ("Family"/"Famille"/"Familia", "The/Les/Los" + plural surname)
 * 4. Person (standard and reversed formats)
 * 5. Unknown (fallback)
 */
export function classifyName(
  input: string,
  options: ParseOptions = {}
): ParsedNameEntity {
  const raw = input;
  const locale = options.locale ?? 'en';

  // Handle empty input
  if (!input || typeof input !== 'string' || !input.trim()) {
    return applyStrict(buildUnknown(typeof input === 'string' ? input : '', '', locale, [], 'person'), options);
  }

  // Normalize input
  let normalized = normalizeInput(input);
  const reasons: ReasonCode[] = [];

  // Extract email/angle bracket content if present
  const angleBracketResult = extractAngleBrackets(normalized);
  if (angleBracketResult && hasAtSymbol(angleBracketResult.bracket)) {
    normalized = angleBracketResult.display || normalized;
    reasons.push('HAS_EMAIL_OR_HANDLE');
  }

  // Check for @ symbol (email handle)
  if (hasAtSymbol(normalized)) {
    if (!reasons.includes('HAS_EMAIL_OR_HANDLE')) {
      reasons.push('HAS_EMAIL_OR_HANDLE');
    }
    return applyStrict(buildUnknown(raw, normalized, locale, reasons), options);
  }

  // Check for all caps
  if (isAllCaps(normalized)) {
    reasons.push('HAS_ALLCAPS');
  }

  // Explicit name parts are an instruction to interpret this input as a person.
  if (options.personParts) {
    return applyStrict(
      buildPersonEntity(detectPerson(normalized, options), raw, normalized, locale, reasons),
      options
    );
  }

  // Reject bare generic single words ("Trust", "Bank", "Family", "The Family", "Household")
  const cleanForBareCheck = stripAnnotationsForClassification(normalized);
  const bareNormalized = cleanForBareCheck.toLowerCase().replace(/^the\s+/, '').replace(/\.$/, '');
  if (BARE_GENERIC_TOKENS.has(bareNormalized) && tokenize(bareNormalized).length === 1) {
    return applyStrict(buildUnknown(raw, normalized, locale, reasons, guessType(normalized)), options);
  }

  // 1. Organization detection (highest priority)
  const orgResult = detectOrganization(normalized, locale);
  if (orgResult.isOrg) {
    const entity = buildOrganizationEntity(orgResult, raw, normalized, locale, reasons);
    return applyStrict(entity, options);
  }

  // 2. Compound detection
  const compoundResult = detectCompound(normalized, options);
  if (compoundResult.isCompound) {
    const entity = buildCompoundEntity(compoundResult, raw, normalized, options, reasons);
    return applyStrict(entity, options);
  }
  if (compoundResult.isNonPersonGroup) {
    return applyStrict(buildUnknown(raw, normalized, locale, reasons, 'organization'), options);
  }

  // 3. Family/Household detection
  const familyResult = detectFamily(normalized, locale);
  if (familyResult.isFamily) {
    const entity = buildFamilyEntity(familyResult, raw, normalized, locale, reasons);
    return applyStrict(entity, options);
  }

  // Reject leading "The <Non-title>" phrases that did not match org or family (e.g., "The Cure", "The United States", "The Rolling Stones")
  // Allow legitimate English styles starting with "The" (e.g., "The Hon.", "The Rt Hon", "The Venerable", "The Earl of")
  if (startsWithThe(cleanForBareCheck)) {
    const prefixProbe: { prefix?: string } = {};
    extractPrefixes(tokenize(cleanForBareCheck), prefixProbe, locale);
    if (!prefixProbe.prefix) {
      return applyStrict(buildUnknown(raw, normalized, locale, reasons), options);
    }
  }

  // 4. Person detection (strip trailing c/o clause before parsing person parts so "John Smith c/o Acme Inc" parses cleanly)
  const careOfStripped = stripCareOfClause(normalized);
  const personInput = careOfStripped.careOf ? careOfStripped.main : normalized;
  const personResult = detectPerson(personInput, options);
  if (personResult.isPerson) {
    const personExtraReasons: ReasonCode[] = careOfStripped.careOf
      ? [...reasons, 'ORG_CARE_OF']
      : reasons;
    const entity = buildPersonEntity(personResult, raw, normalized, locale, personExtraReasons);
    return applyStrict(entity, options);
  }

  // 5. Unknown fallback
  return applyStrict(buildUnknown(raw, normalized, locale, reasons, guessType(normalized)), options);
}

/**
 * Try to guess what type an unknown string might be
 */
function guessType(text: string): NameKind | undefined {
  if (/\b(corp|company|group|holdings|services|consulting|trust|bank|foundation)\b/i.test(text)) {
    return 'organization';
  }
  if (/\b(family|household|famille|familia)\b/i.test(text)) {
    return 'family';
  }
  if (text.length < 20 && /^[\p{Lu}][\p{Ll}]+(\s+[\p{Lu}][\p{Ll}]+)*$/u.test(text)) {
    return 'person';
  }
  return undefined;
}

/**
 * Build an unknown entity
 */
function buildUnknown(
  raw: string,
  normalized: string,
  locale: string,
  reasons: ReasonCode[],
  guess?: NameKind
): UnknownName {
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: 0.25,
    reasons,
    locale,
  };

  return {
    kind: 'unknown',
    text: normalized || raw,
    guess: guess as Exclude<NameKind, 'unknown' | 'rejected'> | undefined,
    meta,
  };
}

/**
 * Apply validation and strict mode if requested
 */
function applyStrict(entity: ParsedNameEntity, options: ParseOptions): ParsedNameEntity {
  if (entity.kind === 'person' && options.validation && options.validation !== 'none' &&
      !/\p{L}/u.test([entity.given, entity.additionalGiven, entity.family].filter(Boolean).join(' '))) {
    const warning = { code: 'INVALID_NAME' as const, message: 'Name text contains no Unicode letters.' };
    entity.meta.warnings = [...(entity.meta.warnings ?? []), warning.message];
    entity.meta.warningCodes = [...(entity.meta.warningCodes ?? []), warning.code];
    entity.meta.warningDetails = [...(entity.meta.warningDetails ?? []), warning];
    if (options.validation === 'reject') return { kind: 'rejected', rejectedAs: 'person', meta: entity.meta };
  }

  if (options.strictKind === 'person' && entity.kind !== 'person') {
    const meta: ParseMeta = {
      ...entity.meta,
      confidence: 1,
      reasons: [...entity.meta.reasons],
    };

    const rejected: RejectedName = {
      kind: 'rejected',
      rejectedAs: entity.kind === 'rejected' ? 'unknown' : (entity.kind as Exclude<NameKind, 'rejected'>),
      meta,
    };

    return rejected;
  }

  return entity;
}

export function isPerson(entity: ParsedNameEntity): entity is import('./types').PersonName {
  return entity.kind === 'person';
}

export function isOrganization(entity: ParsedNameEntity): entity is import('./types').OrganizationName {
  return entity.kind === 'organization';
}

export function isFamily(entity: ParsedNameEntity): entity is import('./types').FamilyName {
  return entity.kind === 'family' || entity.kind === 'household';
}

export function isCompound(entity: ParsedNameEntity): entity is import('./types').CompoundName {
  return entity.kind === 'compound';
}

export function isUnknown(entity: ParsedNameEntity): entity is UnknownName {
  return entity.kind === 'unknown';
}

export function isRejected(entity: ParsedNameEntity): entity is RejectedName {
  return entity.kind === 'rejected';
}
