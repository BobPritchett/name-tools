/**
 * Unified person detection & parsing module.
 * Supports forward names, reversed names, international particles,
 * locale-aware conventions (en/fr/es), French ALL-CAPS surnames,
 * opt-in given-name evidence, explicit inputOrder, and personParts overrides.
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
import {
  tokenize,
  isNameLikeToken,
  isAllCaps,
  isAllCapsWord,
  isMixedCaseWord,
} from '../normalize';
import {
  extractNickname,
  extractSuffixes,
  extractPrefixes,
  looksLikeKnownOrHeuristicSuffix,
  looksLikeUnknownPostNominalChunk,
  PERSON_HONORIFIC_RE,
} from '../person-parts';
import { buildAffixTokens } from '../affixes';
import {
  isParticle,
  isSurnameBoundaryParticle,
  isMultiWordParticle,
} from '../data/particles';
import { getLocaleProfile, normalizeLocale } from '../locale';

const APOSTROPHE_PARTICLE_SURNAME_RE = /^(?:d|l|de|o)'[\p{Lu}\p{Lt}][\p{L}\p{M}-]*$/iu;
const PLAIN_NAME_WORD_RE = /^[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*$/u;

function isReversedFamilyToken(t: string): boolean {
  return isNameLikeToken(t) || isParticle(t) || APOSTROPHE_PARTICLE_SURNAME_RE.test(t);
}

function looksLikeSuffixChunk(value: string, locale: string = 'en'): boolean {
  if (PERSON_HONORIFIC_RE.test(value.trim())) return false;
  const firstWord = value.trim().split(/\s+/)[0];
  return looksLikeKnownOrHeuristicSuffix(firstWord, locale) || looksLikeUnknownPostNominalChunk(value);
}

function looksLikeForwardNameWithCommaSuffix(parts: string[], locale: string = 'en'): boolean {
  if (parts.length < 2) return false;
  const leftTokens = tokenize(parts[0]);
  if (leftTokens.length === 0 || !leftTokens.every(t => isReversedFamilyToken(t))) {
    return false;
  }
  // For single-token left (mononym like "John, PhD" or "Madonna, III"), require unambiguous suffix
  // evidence so reversed names like "Li, Ma", "Smith, John Jr.", or "Kennedy, J.F., Jr." are not misread.
  if (leftTokens.length === 1) {
    return parts.slice(1).every(p => {
      const trimmed = p.trim();
      if (PERSON_HONORIFIC_RE.test(trimmed)) return false;
      const tokens = buildAffixTokens(trimmed, 'suffix', locale);
      if (!tokens || tokens.length === 0 || !tokens.every(t => t.type !== 'other')) {
        return false;
      }
      // Guard against title-case words that double as given names (e.g. "Ma" in "Li, Ma", "Do" in "Kim, Do")
      return tokens.every(tok => {
        if (tok.type === 'generational' || tok.type === 'dynasticNumber') return true;
        if (tok.normalized === 'ESQ') return true;
        const val = tok.value;
        return /[.]/.test(val) || /[A-Z].*[A-Z]/.test(val);
      });
    });
  }
  return parts.slice(1).every(p => looksLikeSuffixChunk(p, locale));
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
    // Expand multi-word particle entries (e.g. ["de la"] -> 2 leading particle words)
    const particleWordCount = (parts.particles ?? [])
      .flatMap(p => p.split(/\s+/).filter(Boolean))
      .length;
    const familyWords = parts.family.split(/\s+/).filter(Boolean);
    familyWords.forEach((value, idx) => {
      const isLeadingParticle = idx < particleWordCount && isParticle(value);
      tokens.push({
        type: isLeadingParticle ? 'particle' : 'family',
        value,
      });
    });
  }
  if (parts.suffix) tokens.push({ type: 'suffix', value: parts.suffix });
  if (parts.nickname) tokens.push({ type: 'nickname', value: parts.nickname });
  return tokens;
}

function familyPartsFrom(family: string | undefined): string[] | undefined {
  const parts = family?.split(/\s+/).filter(Boolean);
  return parts && parts.length > 0 ? parts : undefined;
}

/**
 * Extract leading particle strings from family name tokens (preserving case for single tokens).
 */
export function extractParticles(familyTokens: string[]): string[] {
  const particles: string[] = [];
  if (familyTokens.length < 2) return particles;

  // Check for multi-word particles first
  const multiWord = isMultiWordParticle(familyTokens);
  if (multiWord) {
    const wordCount = multiWord.split(' ').length;
    if (wordCount < familyTokens.length) {
      particles.push(multiWord);
      return particles;
    }
  }

  // Check individual leading particles (leaving at least 1 core surname token)
  for (let i = 0; i < familyTokens.length - 1; i++) {
    if (isParticle(familyTokens[i])) {
      particles.push(familyTokens[i]);
    } else {
      break;
    }
  }
  return particles;
}

/**
 * Find the start index of a particle-led or conjunction-linked surname by scanning backward
 * from the penultimate token. Stops cleanly on non-particles so Spanish compound given names
 * like "María del Carmen Smith" do not swallow "Carmen" into the surname.
 * Also supports:
 * - Index 0 ("van Gogh" -> surname-only)
 * - Spanish conjunction "y"/"e" ("Pablo Ruiz y Picasso" -> "Ruiz y Picasso")
 * - Prepositional double surnames ("José Maria de Eça de Queirós" -> "de Eça de Queirós")
 */
function findParticleSurnameStart(tokens: string[]): number | null {
  if (tokens.length < 2) return null;

  // Case 1: Spanish/Catalan conjunction "y" / "e" / "i" right before the final surname token
  // e.g. "Pablo Ruiz y Picasso" -> surname starts at "Ruiz" (and any particles preceding "Ruiz")
  const penultIdx = tokens.length - 2;
  const penult = tokens[penultIdx];
  if (tokens.length >= 3 && /^[yei]$/.test(penult) && penultIdx - 1 >= 1) {
    let start = penultIdx - 1;
    // Also attach any particles immediately before the first surname (e.g. "Juan de la Vega y Torres")
    for (let i = start - 1; i >= 1; i--) {
      const adjacent = isParticle(tokens[i + 1]) || (i > 0 && isParticle(tokens[i - 1]));
      if (isSurnameBoundaryParticle(tokens[i], adjacent)) {
        start = i;
      } else {
        break;
      }
    }
    return start;
  }

  // Case 2: Contiguous surname particles directly before the final token.
  // At index 0, only accept a particle when it is lowercase (e.g. "van Gogh", "de la Cruz")
  // or part of a multi-word particle ("Van der Berg", "De la Cruz"), so capitalized given names
  // like "Van Morrison", "Mac Jones", "Della Reese", "Des Lynam", and "Al Pacino" keep their given name.
  let start: number | null = null;
  for (let i = tokens.length - 2; i >= 0; i--) {
    const prevIsParticle = i > 0 && isParticle(tokens[i - 1]);
    const nextIsParticle = i + 1 < tokens.length - 1 && isParticle(tokens[i + 1]);
    if (i === 0) {
      const lowerAtZero = tokens[0] === tokens[0].toLowerCase();
      const multiAtZero = isMultiWordParticle(tokens) !== null;
      if ((lowerAtZero || multiAtZero) && isSurnameBoundaryParticle(tokens[0], nextIsParticle)) {
        start = 0;
      }
      break;
    }
    if (isSurnameBoundaryParticle(tokens[i], prevIsParticle || nextIsParticle)) {
      start = i;
    } else {
      break;
    }
  }

  // Case 3: Prepositional compound surname: particle + Word + particle + Word
  // e.g., "José Maria de Eça de Queirós" -> extends "de Queirós" back to "de Eça de Queirós"
  if (start !== null && start >= 3) {
    const candidateParticleIdx = start - 2;
    const prevAdj = candidateParticleIdx > 0 && isParticle(tokens[candidateParticleIdx - 1]);
    if (isSurnameBoundaryParticle(tokens[candidateParticleIdx], prevAdj)) {
      start = candidateParticleIdx;
      for (let i = start - 1; i >= 1; i--) {
        const adj = isParticle(tokens[i + 1]) || (i > 0 && isParticle(tokens[i - 1]));
        if (isSurnameBoundaryParticle(tokens[i], adj)) {
          start = i;
        } else {
          break;
        }
      }
    }
  }

  return start;
}

/**
 * Detect unambiguous ALL-CAPS surname blocks (French convention: "Jean DUPONT", "DUPONT Jean",
 * "Jean-Pierre DE LA FONTAINE", "DE LA FONTAINE Jean-Pierre").
 */
function detectUppercaseSurname(
  tokens: string[],
  locale: string
): { given: string; additionalGiven?: string; family: string; familyFirst: boolean } | null {
  if (tokens.length < 2) return null;
  const profile = getLocaleProfile(locale);

  const isUpperSurnameToken = (t: string): boolean => !t.includes('.') && isAllCapsWord(t);
  const isUpperOrParticle = (t: string): boolean => isUpperSurnameToken(t) || isParticle(t);
  const isLowerMixedOrInitial = (t: string): boolean => isMixedCaseWord(t) || /^[\p{Lu}]\.?$/u.test(t);

  // Check trailing ALL-CAPS block: "Jean DUPONT", "Jean-Pierre DE LA FONTAINE", "María GARCÍA LÓPEZ"
  let trailStart = tokens.length;
  while (trailStart > 1 && isUpperOrParticle(tokens[trailStart - 1])) {
    trailStart--;
  }
  const trailing = tokens.slice(trailStart);
  const leading = tokens.slice(0, trailStart);
  if (
    leading.length >= 1 &&
    trailing.length >= 1 &&
    trailing.some(isUpperSurnameToken) &&
    leading.every(isLowerMixedOrInitial) &&
    leading.some(isMixedCaseWord)
  ) {
    if (profile.preferUppercaseSurname || trailing.every(isUpperSurnameToken)) {
      return {
        given: leading[0],
        additionalGiven: leading.length > 1 ? leading.slice(1).join(' ') : undefined,
        family: trailing.join(' '),
        familyFirst: false,
      };
    }
  }

  // Check leading ALL-CAPS block ("DUPONT Jean", "DE LA FONTAINE Jean-Pierre").
  // Gate family-first reversal on locales that use ALL-CAPS surnames (e.g. French)
  // so English names like "JD Vance", "AJ Brown", "DJ Khaled", or "BOB Smith" are never reversed.
  if (profile.preferUppercaseSurname) {
    let leadEnd = 0;
    while (leadEnd < tokens.length - 1 && isUpperOrParticle(tokens[leadEnd])) {
      leadEnd++;
    }
    const leadUpper = tokens.slice(0, leadEnd);
    const restMixed = tokens.slice(leadEnd);
    const leadLetters = leadUpper.join('').replace(/[^\p{L}]/gu, '');
    if (
      leadUpper.length >= 1 &&
      restMixed.length >= 1 &&
      leadUpper.some(isUpperSurnameToken) &&
      leadLetters.length >= 3 &&
      restMixed.every(isLowerMixedOrInitial) &&
      restMixed.some(isMixedCaseWord)
    ) {
      return {
        given: restMixed[0],
        additionalGiven: restMixed.length > 1 ? restMixed.slice(1).join(' ') : undefined,
        family: leadUpper.join(' '),
        familyFirst: true,
      };
    }
  }

  return null;
}

/**
 * Try to parse as reversed name format: "Family, Given [Middle] [Suffix] [, Suffix]"
 */
function tryParseReversed(normalized: string, options: ParseOptions = {}): PersonDetectionResult | null {
  const locale = options.locale ?? 'en';
  const components: ParsedName = {};
  const text = extractNickname(normalized, components);
  const { nickname, fullGiven, pronouns, annotations } = components;

  const parts = text.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 6) {
    return null;
  }

  // Forward name followed by comma suffix(es), including mononyms ("John, PhD", "Madonna, III", "John Smith, Jr.")
  if (looksLikeForwardNameWithCommaSuffix(parts, locale)) {
    return null;
  }

  const reasons: ReasonCode[] = [];
  if (fullGiven || pronouns || annotations?.length) {
    reasons.push('HAS_PAREN_ANNOTATION');
  }

  // First part should be family name (supports particles, apostrophes like "d'Angelo", or all-lowercase "smith, john")
  const familyPart = parts[0];
  const familyPartTokens = tokenize(familyPart);
  const allLowercase = normalized === normalized.toLowerCase();
  const validFamilyTokens = familyPartTokens.length > 0 && familyPartTokens.every(t =>
    isReversedFamilyToken(t) || (allLowercase && PLAIN_NAME_WORD_RE.test(t))
  );
  if (!validFamilyTokens) {
    return null;
  }

  // Second part should contain given name (and maybe honorific, middle, or space-separated suffix like "Smith, John Jr.")
  const givenPartComponents: ParsedName = {};
  const givenPartClean = extractSuffixes(parts[1], givenPartComponents, locale);
  const givenTokens = extractPrefixes(tokenize(givenPartClean), components, locale);
  const honorific = components.prefix;
  if (honorific) reasons.push('PERSON_HAS_HONORIFIC');

  const validFirstGiven = givenTokens.length > 0 && (
    isNameLikeToken(givenTokens[0]) || (allLowercase && PLAIN_NAME_WORD_RE.test(givenTokens[0]))
  );
  if (!validFirstGiven) {
    return null;
  }

  // Collect suffixes from both space-separated tail of parts[1] and remaining comma chunks
  const suffixList: string[] = [];
  if (givenPartComponents.suffix) {
    suffixList.push(givenPartComponents.suffix);
  }

  const remainingParts = parts.slice(2);
  for (const part of remainingParts) {
    const firstWord = part.split(/\s+/)[0];
    if (looksLikeKnownOrHeuristicSuffix(firstWord, locale) || looksLikeUnknownPostNominalChunk(part)) {
      suffixList.push(part);
    } else {
      return null;
    }
  }

  const suffix = suffixList.length > 0 ? suffixList.join(', ') : undefined;
  if (suffix) reasons.push('PERSON_HAS_SUFFIX');
  reasons.push('PERSON_REVERSED_FORMAT');

  const given = givenTokens[0];
  const additionalGiven = givenTokens.length > 1 ? givenTokens.slice(1).join(' ') : undefined;

  const family = familyPart;
  const particles = extractParticles(familyPartTokens);
  const confidence: Confidence = suffix ? 1 : 0.75;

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
 * Parse standard (forward) name format
 */
function parseStandardFormat(normalized: string, options: ParseOptions = {}): PersonDetectionResult {
  const locale = options.locale ?? 'en';
  const localeProfile = getLocaleProfile(locale);
  const reasons: ReasonCode[] = [];
  let confidence: Confidence = 0.5;
  let parseConfidence = 0.55;
  let formatConfidence = 1;
  const parseWarnings: ParseWarning[] = [];

  const components: ParsedName = {};
  let text = extractNickname(normalized, components);
  text = extractSuffixes(text, components, locale);
  const tokens = extractPrefixes(tokenize(text), components, locale);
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

  // Reject empty or lone honorific tokens
  if (tokens.length === 0 || (tokens.length === 1 && PERSON_HONORIFIC_RE.test(tokens[0]))) {
    return { isPerson: false, confidence: 0, reasons: [] };
  }

  reasons.push('PERSON_STANDARD_FORMAT');

  let given: string | undefined;
  let middle: string | undefined;
  let additionalGiven: string | undefined;
  let family: string | undefined;
  let reversed = false;
  let alternatives: PersonNameAlternative[] | undefined;
  let givenNameEvidence: GivenNameEvidenceMatch[] | undefined;
  let evidenceUsed = false;

  if (tokens.length === 1) {
    given = tokens[0];
    reasons.push('AMBIGUOUS_SHORT_NAME');
    parseConfidence = 0.45;
  } else {
    const particleStart = findParticleSurnameStart(tokens);
    const upperSurname = (!options.inputOrder || options.inputOrder === 'auto') && !isAllCaps(text)
      ? detectUppercaseSurname(tokens, locale)
      : null;

    if (options.inputOrder === 'family-given') {
      family = tokens[0];
      given = tokens[1];
      additionalGiven = tokens.slice(2).join(' ') || undefined;
      middle = additionalGiven;
      parseConfidence = 1;
    } else if (upperSurname) {
      given = upperSurname.given;
      additionalGiven = upperSurname.additionalGiven;
      middle = additionalGiven;
      family = upperSurname.family;
      reversed = upperSurname.familyFirst;
      parseConfidence = 0.9;
    } else if (particleStart === 0) {
      // Standalone particle-led surname (e.g. "van Gogh", "de la Cruz")
      family = tokens.join(' ');
      parseConfidence = 0.85;
    } else if (particleStart !== null) {
      given = tokens[0];
      family = tokens.slice(particleStart).join(' ');
      if (particleStart > 1) {
        additionalGiven = tokens.slice(1, particleStart).join(' ');
        middle = additionalGiven;
      }
      parseConfidence = 0.9;
    } else if (tokens.length === 2) {
      given = tokens[0];
      family = tokens[1];
      parseConfidence = 0.9;
    } else if (tokens.slice(1, -1).every(token => /^\p{Lu}\.?$/u.test(token))) {
      // Dotted or undotted single-letter middle initial(s): "John Q. Smith", "Harry S Truman", "J. R. R. Tolkien"
      given = tokens[0];
      additionalGiven = tokens.slice(1, -1).join(' ');
      middle = additionalGiven;
      family = tokens[tokens.length - 1];
      parseConfidence = 0.9;
    } else if (tokens.length === 3) {
      given = tokens[0];
      const interior = tokens[1];
      const finalToken = tokens[2];
      givenNameEvidence = collectGivenNameEvidence(tokens, normalized, options, [1]);
      const interiorEvidence = evidenceAt(givenNameEvidence, 1);

      const defaultCompound = localeProfile.preferCompoundFamily;

      alternatives = [
        {
          interpretation: 'given-additional-family',
          given,
          additionalGiven: interior,
          family: finalToken,
          confidence: interiorEvidence?.found ? 0.8 : defaultCompound ? 0.35 : 0.55,
        },
        {
          interpretation: 'given-compound-family',
          given,
          family: `${interior} ${finalToken}`,
          confidence: interiorEvidence?.found === false ? 0.75 : defaultCompound ? 0.65 : 0.45,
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
      } else if (defaultCompound) {
        // Spanish locale default: 3 tokens -> given + 2-part compound surname (with review warnings)
        family = `${interior} ${finalToken}`;
        parseConfidence = 0.65;
        formatConfidence = 0.9;
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_MIDDLE_OR_FAMILY',
          `Defaulted "${interior} ${finalToken}" to a compound family name for locale "${normalizeLocale(locale)}"; confirm if "${interior}" is an additional given name.`,
          interior,
          1
        ));
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_DOUBLE_SURNAME',
          `The name may also be interpreted with "${interior}" as an additional given name.`,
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
      given = tokens[0];
      const interiorTokens = tokens.slice(1, -1);
      const interiorIndices = interiorTokens.map((_, offset) => offset + 1);
      givenNameEvidence = collectGivenNameEvidence(tokens, normalized, options, interiorIndices);
      const interiorEvidence = interiorTokens.map((_, offset) => evidenceAt(givenNameEvidence, offset + 1));

      // Check for a clean split point from found given names -> unfound surname tokens
      // e.g. "José María García López" with María=true, García=false -> middle: "María", family: "García López"
      let splitAt: number | null = null;
      if (interiorEvidence.length > 0 && interiorEvidence.every(e => e !== undefined)) {
        const firstNotFound = interiorEvidence.findIndex(e => e?.found === false);
        if (firstNotFound !== -1 && interiorEvidence.slice(firstNotFound).every(e => e?.found === false)) {
          splitAt = firstNotFound + 1; // index in `tokens`
        }
      }

      alternatives = [
        {
          interpretation: 'given-additional-family',
          given,
          additionalGiven: interiorTokens.join(' '),
          family: tokens[tokens.length - 1],
          confidence: splitAt !== null ? 0.3 : 0.5,
        },
        {
          interpretation: 'given-compound-family',
          given,
          additionalGiven: tokens.length === 4 ? tokens[1] : undefined,
          family: tokens.length === 4 ? tokens.slice(2).join(' ') : tokens.slice(1).join(' '),
          confidence: splitAt !== null ? 0.65 : 0.45,
        },
      ];

      if (splitAt !== null) {
        additionalGiven = splitAt > 1 ? tokens.slice(1, splitAt).join(' ') : undefined;
        middle = additionalGiven;
        family = tokens.slice(splitAt).join(' ');
        evidenceUsed = true;
        parseConfidence = 0.65;
        formatConfidence = 0.85;
        parseWarnings.push(makeWarning(
          'AMBIGUOUS_MIDDLE_OR_FAMILY',
          `Interpreted "${tokens.slice(splitAt).join(' ')}" as possible compound family-name text using first-name evidence.`,
          tokens[splitAt],
          splitAt
        ));
        parseWarnings.push(makeWarning(
          'LOSSY_DISPLAY_RISK',
          'Compact display should preserve ambiguous tokens unless a consumer override confirms boundaries.',
          tokens[splitAt],
          splitAt
        ));
      } else {
        additionalGiven = interiorTokens.join(' ') || undefined;
        middle = additionalGiven;
        family = tokens[tokens.length - 1];
        parseConfidence = 0.5;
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
      reversed,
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
    const base = tryParseReversed(normalized, options) ?? parseStandardFormat(normalized, options);
    const derivedParticles = family ? extractParticles(tokenize(family)) : [];
    const entity = {
      ...base.entity,
      kind: 'person' as const,
      given,
      middle: additionalGiven,
      additionalGiven,
      family,
      familyParts: familyPartsFrom(family),
      particles: derivedParticles.length > 0 ? derivedParticles : undefined,
      alternatives: undefined,
      givenNameEvidence: undefined,
    };
    entity.tokens = buildPersonTokens(entity);
    return {
      isPerson: true,
      confidence: 1,
      confidenceDetail: { kind: 1, parse: 1, format: 1 },
      reasons: base.reasons.length > 0 ? base.reasons : ['PERSON_STANDARD_FORMAT'],
      entity,
    };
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
  locale: string = 'en',
  extraReasons: ReasonCode[] = []
): PersonName {
  const reasons = Array.from(new Set([...result.reasons, ...extraReasons]));
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: result.confidence,
    confidenceDetail: result.confidenceDetail,
    reasons,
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
