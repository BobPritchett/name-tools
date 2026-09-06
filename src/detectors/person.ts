/**
 * Person detection module with reversed name support
 */

import type {
  PersonName,
  ReasonCode,
  Confidence,
  ParseMeta,
  ParseOptions,
  WarningCode,
  ParseWarning,
  ConfidenceDetail,
  GivenNameEvidenceMatch,
  PersonNameAlternative,
  NameToken,
  ParsedName,
} from '../types';
import { tokenize, isNameLikeToken } from '../normalize';
import {
  extractNickname, extractSuffixes, extractPrefixes, looksLikeKnownOrHeuristicSuffix,
  looksLikeUnknownPostNominalChunk, PERSON_HONORIFIC_RE,
} from '../person-parts';
import { isParticle, isMultiWordParticle } from '../data/particles';

function looksLikeSuffixChunk(value: string): boolean {
  if (PERSON_HONORIFIC_RE.test(value.trim())) return false;
  const firstWord = value.trim().split(/\s+/)[0];
  return looksLikeKnownOrHeuristicSuffix(firstWord) || looksLikeUnknownPostNominalChunk(value);
}

function looksLikeForwardNameWithCommaSuffix(parts: string[]): boolean {
  if (parts.length < 2 || !parts.slice(1).every(looksLikeSuffixChunk)) {
    return false;
  }

  const leftTokens = tokenize(parts[0]);
  return leftTokens.length >= 2 && leftTokens.every(t => isNameLikeToken(t) || isParticle(t));
}

export interface PersonDetectionResult {
  isPerson: boolean;
  confidence: Confidence;
  confidenceDetail?: ConfidenceDetail;
  reasons: ReasonCode[];
  warnings?: string[];
  warningCodes?: WarningCode[];
  warningDetails?: ParseWarning[];
  entity?: Omit<PersonName, 'meta'>;
}

function makeWarning(code: WarningCode, message: string, token?: string, index?: number): ParseWarning {
  return { code, message, token, index };
}

function detailsFromWarnings(warnings: ParseWarning[]): {
  warnings?: string[];
  warningCodes?: WarningCode[];
  warningDetails?: ParseWarning[];
} {
  if (warnings.length === 0) return {};
  return {
    warnings: warnings.map(w => w.message),
    warningCodes: Array.from(new Set(warnings.map(w => w.code))),
    warningDetails: warnings,
  };
}

function collectGivenNameEvidence(
  tokens: string[],
  raw: string,
  options: ParseOptions,
  candidateIndices: number[]
): GivenNameEvidenceMatch[] | undefined {
  if (!options.givenNameEvidence) return undefined;

  const matches: GivenNameEvidenceMatch[] = [];
  candidateIndices.forEach((index) => {
    const token = tokens[index];
    if (!token) return;
    const evidence = options.givenNameEvidence?.(token, { raw, tokens, index });
    if (!evidence) return;
    matches.push({ ...evidence, token, index });
  });

  return matches.length > 0 ? matches : undefined;
}

function evidenceAt(
  evidence: GivenNameEvidenceMatch[] | undefined,
  index: number
): GivenNameEvidenceMatch | undefined {
  return evidence?.find(e => e.index === index);
}

function buildPersonTokens(parts: {
  honorific?: string;
  given?: string;
  additionalGiven?: string;
  family?: string;
  suffix?: string;
  nickname?: string;
  particles?: string[];
}): NameToken[] {
  const tokens: NameToken[] = [];
  if (parts.honorific) tokens.push({ type: 'prefix', value: parts.honorific });
  if (parts.given) tokens.push({ type: 'given', value: parts.given });
  if (parts.additionalGiven) {
    for (const value of parts.additionalGiven.split(/\s+/).filter(Boolean)) {
      tokens.push({ type: 'middle', value });
    }
  }
  if (parts.family) {
    const particleSet = new Set((parts.particles ?? []).map(p => p.toLowerCase()));
    for (const value of parts.family.split(/\s+/).filter(Boolean)) {
      tokens.push({
        type: particleSet.has(value.toLowerCase()) ? 'particle' : 'family',
        value,
      });
    }
  }
  if (parts.suffix) tokens.push({ type: 'suffix', value: parts.suffix });
  if (parts.nickname) tokens.push({ type: 'nickname', value: parts.nickname });
  return tokens;
}

function familyPartsFrom(family: string | undefined): string[] | undefined {
  const parts = family?.split(/\s+/).filter(Boolean);
  return parts && parts.length > 0 ? parts : undefined;
}

function findParticleSurnameStart(tokens: string[]): number | null {
  let start: number | null = null;

  for (let i = tokens.length - 2; i >= 1; i--) {
    if (isParticle(tokens[i])) {
      start = i;
      continue;
    }
    if (start !== null) {
      break;
    }
  }

  return start;
}

/**
 * Try to parse as reversed name format: "Family, Given [Middle] [, Suffix]"
 */
function tryParseReversed(normalized: string, options: ParseOptions = {}): PersonDetectionResult | null {
  const components: ParsedName = {};
  const text = extractNickname(normalized, components);
  const { nickname, fullGiven, pronouns, annotations } = components;

  // Split on commas
  const parts = text.split(',').map(p => p.trim()).filter(Boolean);

  // Must have 2-4 comma-separated parts
  if (parts.length < 2 || parts.length > 4) {
    return null;
  }

  if (looksLikeForwardNameWithCommaSuffix(parts)) {
    return null;
  }

  const reasons: ReasonCode[] = [];

  // First part should be family name
  const familyPart = parts[0];
  if (!familyPart || !tokenize(familyPart).every(t => isNameLikeToken(t) || isParticle(t))) {
    return null;
  }

  // Second part should contain given name (and maybe middle)
  const givenPart = parts[1];
  const givenTokens = extractPrefixes(tokenize(givenPart), components);
  const honorific = components.prefix;
  if (honorific) reasons.push('PERSON_HAS_HONORIFIC');
  if (givenTokens.length === 0 || !isNameLikeToken(givenTokens[0])) {
    return null;
  }

  // Check for suffix in remaining parts
  let suffix: string | undefined;
  const remainingParts = parts.slice(2);

  for (const part of remainingParts) {
    const firstWord = part.split(/\s+/)[0];
    if (looksLikeKnownOrHeuristicSuffix(firstWord) || looksLikeUnknownPostNominalChunk(part)) {
      suffix = suffix ? `${suffix}, ${part}` : part;
      reasons.push('PERSON_HAS_SUFFIX');
    } else {
      // Non-suffix in later comma position - might not be reversed name
      return null;
    }
  }

  reasons.push('PERSON_REVERSED_FORMAT');

  // Parse given/middle from givenPart
  const given = givenTokens[0];
  const middle = givenTokens.length > 1 ? givenTokens.slice(1).join(' ') : undefined;

  // Family might include particles (van, de, etc.)
  const familyTokens = tokenize(familyPart);
  const family = familyPart;
  const particles = extractParticles(familyTokens);

  // Higher confidence if suffix detected
  const confidence: Confidence = suffix ? 1 : 0.75;
  const additionalGiven = middle;
  const tokens = buildPersonTokens({
    honorific,
    given,
    additionalGiven,
    family,
    suffix,
    nickname,
    particles,
  });

  return {
    isPerson: true,
    confidence,
    confidenceDetail: {
      kind: confidence,
      parse: suffix ? 0.98 : 0.9,
      format: 1,
    },
    reasons,
    entity: {
      kind: 'person',
      honorific,
      given,
      fullGiven,
      pronouns,
      annotations,
      middle: additionalGiven,
      additionalGiven,
      family,
      familyParts: familyPartsFrom(family),
      suffix,
      nickname,
      particles: particles.length > 0 ? particles : undefined,
      reversed: true,
      tokens,
    },
  };
}

/**
 * Extract particle strings from family name tokens
 */
function extractParticles(familyTokens: string[]): string[] {
  const particles: string[] = [];
  // Check for multi-word particles first
  const multiWord = isMultiWordParticle(familyTokens);
  if (multiWord) {
    particles.push(multiWord);
    return particles;
  }
  // Check individual tokens
  for (const token of familyTokens) {
    if (isParticle(token)) {
      particles.push(token);
    } else {
      break; // Particles must be at the start of the family name
    }
  }
  return particles;
}

/**
 * Parse standard (forward) name format
 */
function parseStandardFormat(normalized: string, options: ParseOptions = {}): PersonDetectionResult {
  const reasons: ReasonCode[] = [];
  let confidence: Confidence = 0.5;
  let parseConfidence = 0.55;
  let formatConfidence = 1;
  const parseWarnings: ParseWarning[] = [];

  const components: ParsedName = {};
  let text = extractNickname(normalized, components);
  text = extractSuffixes(text, components);
  const tokens = extractPrefixes(tokenize(text), components);
  const { prefix: honorific, nickname, suffix, fullGiven, pronouns, annotations } = components;
  if (honorific) {
    reasons.push('PERSON_HAS_HONORIFIC');
    confidence = 0.75;
  }
  if (suffix) {
    reasons.push('PERSON_HAS_SUFFIX');
    confidence = 0.75;
  }
  if (fullGiven || pronouns || annotations?.length) reasons.push('HAS_PAREN_ANNOTATION');

  // Now tokens should be: [given, ...middle, family] or just [given] or [family]
  if (tokens.length === 0 || tokens.length === 1 && PERSON_HONORIFIC_RE.test(tokens[0])) {
    return { isPerson: false, confidence: 0, reasons: [] };
  }

  reasons.push('PERSON_STANDARD_FORMAT');

  let given: string | undefined;
  let middle: string | undefined;
  let additionalGiven: string | undefined;
  let family: string | undefined;
  let alternatives: PersonNameAlternative[] | undefined;
  let givenNameEvidence: GivenNameEvidenceMatch[] | undefined;
  let evidenceUsed = false;

  if (tokens.length === 1) {
    // Single token - treat as given name (could also be family, but we default to given)
    given = tokens[0];
    reasons.push('AMBIGUOUS_SHORT_NAME');
    parseConfidence = 0.45;
  } else {
    given = tokens[0];

    const particleStart = findParticleSurnameStart(tokens);
    if (options.inputOrder === 'family-given') {
      family = tokens[0];
      given = tokens[1];
      additionalGiven = tokens.slice(2).join(' ') || undefined;
      middle = additionalGiven;
      parseConfidence = 1;
    } else if (particleStart !== null) {
      family = tokens.slice(particleStart).join(' ');
      if (particleStart > 1) {
        additionalGiven = tokens.slice(1, particleStart).join(' ');
        middle = additionalGiven;
      }
      parseConfidence = 0.9;
    } else if (tokens.length === 2) {
      family = tokens[1];
      parseConfidence = 0.9;
    } else if (tokens.slice(1, -1).every(token => /^\p{Lu}\.$/u.test(token))) {
      additionalGiven = tokens.slice(1, -1).join(' ');
      middle = additionalGiven;
      family = tokens[tokens.length - 1];
      parseConfidence = 0.9;
    } else if (tokens.length === 3) {
      const interior = tokens[1];
      const finalToken = tokens[2];
      givenNameEvidence = collectGivenNameEvidence(tokens, normalized, options, [1]);
      const interiorEvidence = evidenceAt(givenNameEvidence, 1);

      alternatives = [
        {
          interpretation: 'given-additional-family',
          given,
          additionalGiven: interior,
          family: finalToken,
          confidence: interiorEvidence?.found ? 0.8 : 0.55,
        },
        {
          interpretation: 'given-compound-family',
          given,
          family: `${interior} ${finalToken}`,
          confidence: interiorEvidence?.found === false ? 0.75 : 0.45,
        },
      ];

      if (interiorEvidence?.found) {
        additionalGiven = interior;
        middle = interior;
        family = finalToken;
        evidenceUsed = true;
        parseConfidence = 0.75;
      } else if (interiorEvidence?.found === false) {
        family = `${interior} ${finalToken}`;
        evidenceUsed = true;
        parseConfidence = 0.7;
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_MIDDLE_OR_FAMILY',
          `Interpreted "${interior}" as possible family-name text because first-name evidence did not find it.`,
          interior,
          1
        ));
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_DOUBLE_SURNAME',
          `The family name may contain both "${interior}" and "${finalToken}".`,
          interior,
          1
        ));
        parseWarnings.push(makeWarning(
          'LOSSY_DISPLAY_RISK',
          'Compact display should preserve this token unless a consumer override confirms it is additional-given text.',
          interior,
          1
        ));
      } else {
        additionalGiven = interior;
        middle = interior;
        family = finalToken;
        parseConfidence = 0.55;
        formatConfidence = 0.85;
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_MIDDLE_OR_FAMILY',
          `Could not determine whether "${interior}" is an additional given name or part of the family name.`,
          interior,
          1
        ));
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_DOUBLE_SURNAME',
          `The name may be interpreted with "${interior} ${finalToken}" as a compound family name.`,
          interior,
          1
        ));
        parseWarnings.push(makeWarning(
          'LOSSY_DISPLAY_RISK',
          'Compact display should preserve this token unless a consumer override confirms it is additional-given text.',
          interior,
          1
        ));
      }
    } else {
      const interiorTokens = tokens.slice(1, -1);
      const interiorIndices = interiorTokens.map((_, offset) => offset + 1);
      givenNameEvidence = collectGivenNameEvidence(tokens, normalized, options, interiorIndices);
      const interiorEvidence = interiorTokens.map((_, offset) => evidenceAt(givenNameEvidence, offset + 1));
      const allInteriorCheckedNotFound =
        interiorEvidence.length > 0 && interiorEvidence.every(e => e?.found === false);

      if (allInteriorCheckedNotFound) {
        family = tokens.slice(1).join(' ');
        evidenceUsed = true;
        parseConfidence = 0.65;
      } else {
        additionalGiven = interiorTokens.join(' ') || undefined;
        middle = additionalGiven;
        family = tokens[tokens.length - 1];
        parseConfidence = tokens.length > 3 ? 0.5 : 0.55;
        formatConfidence = 0.85;
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_MIDDLE_OR_FAMILY',
          'Could not determine whether one or more interior tokens are additional given names or family-name text.',
          interiorTokens.join(' ') || undefined,
          1
        ));
        parseWarnings.push(makeWarning(
          'LOSSY_DISPLAY_RISK',
          'Compact display should preserve ambiguous interior tokens unless a consumer override confirms they are additional-given text.',
          interiorTokens.join(' ') || undefined,
          1
        ));
      }
    }
    confidence = Math.max(confidence, 0.75) as Confidence;
  }

  const particles: string[] = [];
  if (family) {
    const famParticles = extractParticles(family.split(/\s+/));
    for (const p of famParticles) {
      if (!particles.includes(p)) {
        particles.push(p);
      }
    }
  }

  if (evidenceUsed) {
    parseWarnings.push(makeWarning(
      'GIVEN_NAME_EVIDENCE_USED',
      'Optional first-name evidence influenced the selected parse.'
    ));
  }

  const warningData = detailsFromWarnings(parseWarnings);
  const tokensOut = buildPersonTokens({
    honorific,
    given,
    additionalGiven,
    family,
    suffix,
    nickname,
    particles,
  });

  return {
    isPerson: true,
    confidence,
    confidenceDetail: {
      kind: confidence,
      parse: parseConfidence,
      format: formatConfidence,
    },
    reasons,
    ...warningData,
    entity: {
      kind: 'person',
      honorific,
      given,
      fullGiven,
      pronouns,
      annotations,
      middle,
      additionalGiven,
      family,
      familyParts: familyPartsFrom(family),
      suffix,
      nickname,
      particles: particles.length > 0 ? particles : undefined,
      reversed: false,
      tokens: tokensOut,
      alternatives,
      givenNameEvidence,
    },
  };
}

/**
 * Detect if input is a person name
 */
export function detectPerson(normalized: string, options: ParseOptions = {}): PersonDetectionResult {
  if (options.personParts) {
    const given = options.personParts.given?.normalize('NFC').trim() || undefined;
    const additionalGiven = options.personParts.additionalGiven?.normalize('NFC').trim() || undefined;
    const family = options.personParts.family?.normalize('NFC').trim() || undefined;
    if (!given && !family) throw new Error('personParts requires a non-empty given or family name.');
    const base = tryParseReversed(normalized) ?? parseStandardFormat(normalized);
    const entity = { ...base.entity, kind: 'person' as const, given, middle: additionalGiven,
      additionalGiven, family, familyParts: familyPartsFrom(family),
      particles: family ? extractParticles(tokenize(family)) : undefined,
      alternatives: undefined, givenNameEvidence: undefined };
    entity.tokens = buildPersonTokens(entity);
    return { isPerson: true, confidence: 1, confidenceDetail: { kind: 1, parse: 1, format: 1 },
      reasons: base.reasons, entity };
  }
  // First try reversed format
  const reversedResult = tryParseReversed(normalized, options);
  if (reversedResult) {
    return reversedResult;
  }

  // Fall back to standard format
  return parseStandardFormat(normalized, options);
}

/**
 * Build a complete PersonName entity
 */
export function buildPersonEntity(
  result: PersonDetectionResult,
  raw: string,
  normalized: string,
  locale: string = 'en'
): PersonName {
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: result.confidence,
    confidenceDetail: result.confidenceDetail,
    reasons: result.reasons,
    warnings: result.warnings,
    warningCodes: result.warningCodes,
    warningDetails: result.warningDetails,
    locale,
  };

  return {
    kind: 'person',
    honorific: result.entity?.honorific,
    given: result.entity?.given,
    fullGiven: result.entity?.fullGiven,
    pronouns: result.entity?.pronouns,
    annotations: result.entity?.annotations,
    middle: result.entity?.middle,
    additionalGiven: result.entity?.additionalGiven,
    family: result.entity?.family,
    familyParts: result.entity?.familyParts,
    suffix: result.entity?.suffix,
    nickname: result.entity?.nickname,
    particles: result.entity?.particles,
    reversed: result.entity?.reversed,
    tokens: result.entity?.tokens,
    alternatives: result.entity?.alternatives,
    givenNameEvidence: result.entity?.givenNameEvidence,
    meta,
  };
}
