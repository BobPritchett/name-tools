/**
 * Family/Household detection module (supports English, French, and Spanish patterns)
 */

import type { FamilyName, FamilyStyle, ReasonCode, Confidence, ParseMeta } from '../types';
import {
  startsWithThe,
  stripLeadingThe,
  hasPluralSurnameEnding,
  stripAnnotationsForClassification,
  tokenize,
  isNameLikeToken,
} from '../normalize';
import { isParticle } from '../data/particles';
import { normalizeLocale } from '../locale';

const FAMILY_WORD_END_RE = /\b(family|household)\s*$/i;
const FAMILY_WORD_RE = /\b(family|household|famille|familia)\b/i;

// French: "Famille Dupont", "La famille Dupont"
const FRENCH_FAMILY_START_RE = /^(?:(la)\s+)?(famille)\s+(.+)$/i;
// Spanish: "Familia García", "La familia García"
const SPANISH_FAMILY_START_RE = /^(?:(la)\s+)?(familia)\s+(.+)$/i;
// French plural: "Les Dupont"
const FRENCH_LES_RE = /^(les)\s+(.+)$/i;
// Spanish plural: "Los García"
const SPANISH_LOS_RE = /^(los)\s+(.+)$/i;

// Well-known place/non-family names starting with Los/Les
const NON_FAMILY_PLACE_NAMES = new Set([
  'los angeles', 'los alamos', 'los gatos', 'los altos', 'los banos',
  'los cabos', 'los mochis', 'los teques', 'los reyes', 'los olivos',
]);

export interface FamilyDetectionResult {
  isFamily: boolean;
  confidence: Confidence;
  reasons: ReasonCode[];
  entity?: Omit<FamilyName, 'meta'>;
}

/**
 * Check if a candidate surname phrase consists of optional particles + 1 core surname token
 * (so "Smiths", "Van Burens", "De La Cruzes", "Garcías" pass, while "United States" or "Rolling Stones" fail).
 */
function isSingleSurnamePhrase(phrase: string): boolean {
  const tokens = tokenize(phrase);
  if (tokens.length === 0) return false;
  let i = 0;
  while (i < tokens.length - 1 && isParticle(tokens[i])) {
    i++;
  }
  const coreTokens = tokens.slice(i);
  return coreTokens.length === 1 && isNameLikeToken(coreTokens[0]);
}

function hasGivenNameTokens(text: string): boolean {
  const tokens = tokenize(text);
  const familyWordIdx = tokens.findIndex(t => /^(family|household)$/i.test(t));

  if (familyWordIdx > 0) {
    const beforeFamily = tokens.slice(0, familyWordIdx);
    return beforeFamily.length > 2 && beforeFamily.every(isNameLikeToken);
  }

  return false;
}

/**
 * Detect if input is a family/household name.
 * Strips outer parenthetical/bracketed annotations non-destructively so
 * "The Smith Family (cabin)" is still classified as a family.
 */
export function detectFamily(normalized: string, locale: string = 'en'): FamilyDetectionResult {
  const lang = normalizeLocale(locale);
  const clean = stripAnnotationsForClassification(normalized);
  if (!clean) return { isFamily: false, confidence: 0, reasons: [] };

  const reasons: ReasonCode[] = [];

  // 1. French "Famille <Surname>" / "La famille <Surname>"
  const frFamilyMatch = clean.match(FRENCH_FAMILY_START_RE);
  if (frFamilyMatch) {
    const surname = frFamilyMatch[3].trim();
    if (surname) {
      if (frFamilyMatch[1]) reasons.push('FAMILY_STARTS_WITH_THE');
      reasons.push('FAMILY_HAS_FAMILY_WORD');
      return {
        isFamily: true,
        confidence: 1,
        reasons,
        entity: {
          kind: 'family',
          article: frFamilyMatch[1] ? 'La' : undefined,
          familyName: surname,
          style: 'familyWord',
          familyWord: 'Famille',
        },
      };
    }
  }

  // 2. Spanish "Familia <Surname>" / "La familia <Surname>"
  const esFamilyMatch = clean.match(SPANISH_FAMILY_START_RE);
  if (esFamilyMatch) {
    const surname = esFamilyMatch[3].trim();
    if (surname) {
      if (esFamilyMatch[1]) reasons.push('FAMILY_STARTS_WITH_THE');
      reasons.push('FAMILY_HAS_FAMILY_WORD');
      return {
        isFamily: true,
        confidence: 1,
        reasons,
        entity: {
          kind: 'family',
          article: esFamilyMatch[1] ? 'La' : undefined,
          familyName: surname,
          style: 'familyWord',
          familyWord: 'Familia',
        },
      };
    }
  }

  // 3. French "Les <Surname>" (single surname phrase; enabled in fr locale)
  if (lang === 'fr') {
    const frLesMatch = clean.match(FRENCH_LES_RE);
    if (frLesMatch && isSingleSurnamePhrase(frLesMatch[2])) {
      reasons.push('FAMILY_STARTS_WITH_THE', 'FAMILY_PLURAL_SURNAME', 'AMBIGUOUS_THE_PLURAL');
      return {
        isFamily: true,
        confidence: 0.5,
        reasons,
        entity: {
          kind: 'family',
          article: 'Les',
          familyName: frLesMatch[2].trim(),
          style: 'pluralSurname',
        },
      };
    }
  }

  // 4. Spanish "Los <Surname>" (single surname phrase; enabled in es locale, excludes cities like Los Angeles)
  if (lang === 'es' && !NON_FAMILY_PLACE_NAMES.has(clean.toLowerCase())) {
    const esLosMatch = clean.match(SPANISH_LOS_RE);
    if (esLosMatch && isSingleSurnamePhrase(esLosMatch[2])) {
      reasons.push('FAMILY_STARTS_WITH_THE', 'FAMILY_PLURAL_SURNAME', 'AMBIGUOUS_THE_PLURAL');
      return {
        isFamily: true,
        confidence: 0.5,
        reasons,
        entity: {
          kind: 'family',
          article: 'Los',
          familyName: esLosMatch[2].trim(),
          style: 'pluralSurname',
        },
      };
    }
  }

  // 5. English patterns
  const hasThe = startsWithThe(clean);
  if (hasThe) {
    reasons.push('FAMILY_STARTS_WITH_THE');
  }
  const withoutThe = hasThe ? stripLeadingThe(clean) : clean;

  // Check for "Family" or "Household" at the end (must have a non-empty surname before it)
  const familyWordMatch = withoutThe.match(FAMILY_WORD_END_RE);
  if (familyWordMatch) {
    const familyName = withoutThe.slice(0, familyWordMatch.index!).trim();
    if (!familyName) {
      // Bare "Family", "The Family", "Household", "The Household" -> not a valid family entity
      return { isFamily: false, confidence: 0, reasons: [] };
    }

    reasons.push('FAMILY_ENDS_WITH_FAMILY', 'FAMILY_HAS_FAMILY_WORD');
    const word = familyWordMatch[1].toLowerCase();
    const kind: 'family' | 'household' = word === 'household' ? 'household' : 'family';
    const familyWord: 'Family' | 'Household' = word === 'household' ? 'Household' : 'Family';
    const confidence: Confidence = hasGivenNameTokens(withoutThe) ? 0.75 : 1;

    return {
      isFamily: true,
      confidence,
      reasons,
      entity: {
        kind,
        article: hasThe ? 'The' : undefined,
        familyName,
        style: 'familyWord',
        familyWord,
      },
    };
  }

  // Check for English plural surname pattern ("The Smiths", "The Joneses", "The Van Burens", "The Garcías")
  // Restrict to single surname phrase (optional particles + 1 surname) to avoid "The United States" / "The Rolling Stones"
  if (hasThe && hasPluralSurnameEnding(withoutThe) && isSingleSurnamePhrase(withoutThe)) {
    reasons.push('FAMILY_PLURAL_SURNAME');
    let confidence: Confidence = 0.75;
    if (!FAMILY_WORD_RE.test(clean)) {
      reasons.push('AMBIGUOUS_THE_PLURAL');
      confidence = 0.5;
    }

    return {
      isFamily: true,
      confidence,
      reasons,
      entity: {
        kind: 'family',
        article: 'The',
        familyName: withoutThe.trim(),
        style: 'pluralSurname',
      },
    };
  }

  return { isFamily: false, confidence: 0, reasons: [] };
}

/**
 * Build a complete FamilyName entity
 */
export function buildFamilyEntity(
  result: FamilyDetectionResult,
  raw: string,
  normalized: string,
  locale: string = 'en',
  extraReasons: ReasonCode[] = []
): FamilyName {
  const reasons = Array.from(new Set([...result.reasons, ...extraReasons]));
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: result.confidence,
    reasons,
    locale,
  };

  return {
    kind: result.entity?.kind || 'family',
    article: result.entity?.article,
    familyName: result.entity?.familyName || normalized,
    style: result.entity?.style || 'familyWord',
    familyWord: result.entity?.familyWord,
    meta,
  };
}
