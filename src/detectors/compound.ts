/**
 * Compound name detection module (multi-person in one field)
 *
 * Handles patterns like:
 * - "Bob & Mary Smith" (shared surname)
 * - "John, Jane, and Bob Smith" (3+ Oxford comma compound)
 * - "Mr. & Mrs. Smith", "Prof. & Mrs. John Smith", "M. et Mme Dupont", "Sr. y Sra. García"
 * - "Mr. & Mrs. John Smith Jr.", "Mr. & Mrs. John Q. Smith"
 * - "Drs. John and Jane Doe", "MM. Jean et Pierre Dupont", "Sres. Juan y Carlos García"
 * - "Smith, Bill & Mary" (reversed format)
 * - "Jean et Marie Dupont" (French), "Juan y María García" (Spanish)
 */

import type {
  CompoundName,
  CompoundConnector,
  PersonName,
  UnknownName,
  ReasonCode,
  Confidence,
  ParseMeta,
  ParseOptions,
} from '../types';
import { tokenize, isNameLikeToken } from '../normalize';
import { detectPerson, extractParticles } from './person';
import { PERSON_HONORIFIC_RE } from '../person-parts';
import { scanDelimiters } from '../delimiters';
import { normalizeLocale } from '../locale';

export type ExtendedConnector = CompoundConnector | ';' | '|' | '/';

/**
 * Canonical forms for individual honorifics allowed in paired patterns ("Prof. & Mrs.", "M. et Mme", "Sr. y Sra.")
 */
const PAIRABLE_HONORIFICS: Record<string, string> = {
  mr: 'Mr.',
  mrs: 'Mrs.',
  ms: 'Ms.',
  miss: 'Miss',
  mx: 'Mx',
  dr: 'Dr.',
  dra: 'Dra.',
  prof: 'Prof.',
  profa: 'Profa.',
  rev: 'Rev.',
  capt: 'Capt.',
  col: 'Col.',
  gen: 'Gen.',
  maj: 'Maj.',
  sir: 'Sir',
  lady: 'Lady',
  lord: 'Lord',
  dame: 'Dame',
  m: 'M.',
  monsieur: 'Monsieur',
  mme: 'Mme',
  madame: 'Madame',
  mlle: 'Mlle',
  sr: 'Sr.',
  sra: 'Sra.',
  srta: 'Srta.',
};

const SYMBOL_PAIRED_HONORIFIC_RE = new RegExp(
  `^(${Object.keys(PAIRABLE_HONORIFICS).join('|')})\\.?\\s*(&|\\+)\\s*(${Object.keys(PAIRABLE_HONORIFICS).join('|')})\\.?(?=\\s+|$)`,
  'i'
);

const WORD_PAIRED_HONORIFIC_RE = new RegExp(
  `^(${Object.keys(PAIRABLE_HONORIFICS).join('|')})\\.?\\s+(and|et|y|e)\\s+(${Object.keys(PAIRABLE_HONORIFICS).join('|')})\\.?(?=\\s+|$)`,
  'i'
);

/**
 * Plural honorifics and their singular equivalents (English, French, Spanish)
 */
const PLURAL_HONORIFICS: Record<string, string> = {
  drs: 'Dr.',
  'drs.': 'Dr.',
  doctors: 'Dr.',
  messrs: 'Mr.',
  'messrs.': 'Mr.',
  messieurs: 'Mr.',
  mmes: 'Mrs.',
  'mmes.': 'Mrs.',
  mesdames: 'Mrs.',
  profs: 'Prof.',
  'profs.': 'Prof.',
  professors: 'Prof.',
  revs: 'Rev.',
  'revs.': 'Rev.',
  reverends: 'Rev.',
  // French
  mm: 'M.',
  'mm.': 'M.',
  mlles: 'Mlle',
  'mlles.': 'Mlle',
  mesdemoiselles: 'Mlle',
  // Spanish
  sres: 'Sr.',
  'sres.': 'Sr.',
  senores: 'Sr.',
  'señores': 'Sr.',
  sras: 'Sra.',
  'sras.': 'Sra.',
  senoras: 'Sra.',
  'señoras': 'Sra.',
  dres: 'Dr.',
  'dres.': 'Dr.',
  doctores: 'Dr.',
};

/**
 * Business/group nouns that mark a side as non-person when that side consists solely of such words
 * (e.g. "Research & Development", "Smith & Sons", "Arts & Crafts", "Sales & Support"),
 * without falsely rejecting couples whose surname happens to be a business word
 * (e.g. "John & Mary Sales", "Tom and Linda Crafts", "John and Jane Brothers").
 */
const NON_PERSON_SIDE_WORDS = new Set([
  'research', 'development', 'sons', 'daughters', 'brothers', 'bros', 'sisters',
  'associates', 'partners', 'friends', 'family', 'household', 'crafts', 'arts',
  'sales', 'support', 'marketing', 'finance', 'operations', 'logistics',
  'consulting', 'engineering', 'manufacturing', 'services', 'solutions',
  'holdings', 'enterprises', 'supply', 'supplies', 'equipment', 'products',
  'industries', 'technologies', 'systems', 'communications', 'media',
  'company', 'co', 'corp', 'inc', 'llc', 'ltd', 'group', 'management',
]);

const SINGLE_HONORIFIC_RE = PERSON_HONORIFIC_RE;

function getConnectorType(connector: string): CompoundConnector {
  const lower = connector.toLowerCase().trim();
  if (lower === '&') return '&';
  if (lower === 'and') return 'and';
  if (lower === '+') return '+';
  if (lower === 'et') return 'et';
  if (lower === 'y') return 'y';
  if (lower === 'e') return 'e';
  return 'unknown';
}

export interface CompoundDetectionResult {
  isCompound: boolean;
  /** True when the input matched a non-person "&" phrase (e.g. "Research & Development") that should classify as unknown */
  isNonPersonGroup?: boolean;
  confidence: Confidence;
  reasons: ReasonCode[];
  connector?: CompoundConnector;
  parts?: string[];
  leftPart?: string;
  rightPart?: string;
  sharedFamily?: string;
  pairedHonorifics?: { first: string; second: string };
  /** Parsed remainder when paired honorific precedes a full person name (e.g. "Mr. & Mrs. John Smith Jr.") */
  pairedPrimaryMember?: Omit<PersonName, 'meta'>;
  pluralHonorific?: string;
  singularHonorific?: string;
}

function detectPairedHonorifics(
  text: string,
  locale: string
): { matchLength: number; first: string; second: string; connector: CompoundConnector } | null {
  const match = text.match(SYMBOL_PAIRED_HONORIFIC_RE) || text.match(WORD_PAIRED_HONORIFIC_RE);
  if (!match) return null;

  const rawFirst = match[1];
  const rawConnector = match[2];
  const rawSecond = match[3];
  const firstKey = rawFirst.toLowerCase();
  const secondKey = rawSecond.toLowerCase();
  const connLower = rawConnector.toLowerCase();
  const lang = normalizeLocale(locale);

  // Limit Spanish word connectors y/e to es locale or Spanish honorific pairs
  const isSpanishPair = ['sr', 'sra', 'srta', 'dr', 'dra'].includes(firstKey) &&
    ['sr', 'sra', 'srta', 'dr', 'dra'].includes(secondKey);
  if ((connLower === 'y' || connLower === 'e') && lang !== 'es' && !isSpanishPair) {
    return null;
  }

  // Limit French word connector et to fr locale or French honorific pairs
  const isFrenchPair = ['m', 'monsieur', 'mme', 'madame', 'mlle'].includes(firstKey) &&
    ['m', 'monsieur', 'mme', 'madame', 'mlle'].includes(secondKey);
  if (connLower === 'et' && lang !== 'fr' && !isFrenchPair) {
    return null;
  }

  // Only allow "m" when dotted (M.) or in fr locale, and in non-fr locales only when paired with Mme/Madame/Mlle
  const firstTokenInText = text.slice(0, match[0].length).split(/\s+/)[0];
  const firstDotted = firstTokenInText.includes('.');
  const secondDotted = match[0].endsWith('.');
  if (firstKey === 'm') {
    if (lang !== 'fr' && (!firstDotted || !['mme', 'madame', 'mlle'].includes(secondKey))) {
      return null;
    }
  }
  if (secondKey === 'm') {
    if (lang !== 'fr' && (!secondDotted || !['mme', 'madame', 'mlle'].includes(firstKey))) {
      return null;
    }
  }

  const first = PAIRABLE_HONORIFICS[firstKey];
  const second = PAIRABLE_HONORIFICS[secondKey];
  if (!first || !second) return null;

  return {
    matchLength: match[0].length,
    first,
    second,
    connector: getConnectorType(rawConnector),
  };
}

function detectPluralHonorific(
  text: string,
  locale: string
): { plural: string; singular: string; remainder: string } | null {
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;

  const firstToken = tokens[0].toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(PLURAL_HONORIFICS, firstToken)) return null;

  const lang = normalizeLocale(locale);
  let singular = PLURAL_HONORIFICS[firstToken];
  if (lang === 'fr' && (firstToken === 'messieurs' || firstToken === 'mm' || firstToken === 'mm.')) {
    singular = 'M.';
  } else if (lang === 'fr' && (firstToken === 'mmes' || firstToken === 'mmes.' || firstToken === 'mesdames')) {
    singular = 'Mme';
  }

  const remainder = tokens.slice(1).join(' ');
  return { plural: tokens[0], singular, remainder };
}

interface ParsedMember {
  honorific?: string;
  given?: string;
  middle?: string;
  fullGiven?: string;
  pronouns?: PersonName['pronouns'];
  annotations?: string[];
  nickname?: string;
  family?: string;
  particles?: string[];
  suffix?: string;
  reversed?: boolean;
  raw: string;
}

function parseMemberTokens(text: string, options: ParseOptions = {}): ParsedMember {
  const honorific = text.match(SINGLE_HONORIFIC_RE);
  if (honorific && honorific[0].length === text.length) {
    return { honorific: text.trim(), raw: text };
  }
  const parsed = detectPerson(text, options).entity;
  return { ...parsed, raw: text };
}

/** Only connectors outside quoted nicknames and annotations separate people. */
function connectorMatches(text: string, locale: string = 'en'): RegExpMatchArray[] {
  const lang = normalizeLocale(locale);
  const { protectedAt } = scanDelimiters(text);
  // Include Spanish y/e when in es locale or when linking people (filtered below for "Ruiz y Picasso")
  const connectorRe = lang === 'es'
    ? /(?:^|\s)(&|and|\+|et|y|e|;|\||\/)(?=\s|$)/gi
    : /(?:^|\s)(&|and|\+|et|;|\||\/)(?=\s|$)/gi;
  return [...text.matchAll(connectorRe)]
    .filter(match => !protectedAt[match.index! + match[0].search(/\S/)]);
}

function splitMembers(text: string, locale: string = 'en'): string[] {
  const matches = connectorMatches(text, locale);
  const parts: string[] = [];
  let start = 0;
  for (const match of matches) {
    parts.push(text.slice(start, match.index).trim());
    start = match.index! + match[0].length;
  }
  parts.push(text.slice(start).trim());

  // Support Oxford-comma / 3+ leading comma-separated members ("John, Jane, and Bob Smith", "John, Jane, Bob & Mary Smith").
  // Require a trailing comma or >= 3 comma items so reversed couples like "Smith, Bill & Mary Ann" stay intact.
  if (parts.length === 2 && parts[0].includes(',')) {
    const leftRaw = parts[0];
    const hasTrailingComma = /,\s*$/.test(leftRaw);
    const commaItems = leftRaw.split(',').map(s => s.trim()).filter(Boolean);
    const allSingleTokens = commaItems.length >= 2 && commaItems.every(item => tokenize(item).length === 1 && isNameLikeToken(item));
    if (allSingleTokens && (hasTrailingComma || commaItems.length >= 3)) {
      return [...commaItems, parts[1]];
    }
  }

  return parts;
}

function looksLikeNonPersonCompound(names: string[]): boolean {
  return names.some(name => {
    const tokens = tokenize(name).map(t => t.toLowerCase().replace(/[.,]+$/, ''));
    if (tokens.length === 0) return false;
    // Only reject when the ENTIRE side consists of non-person business/group words
    // (e.g. "Research & Development", "Smith & Sons", "Arts & Crafts", "Sales & Support")
    // or ends with "Family"/"Household" (e.g. "Smith Family & Friends").
    if (tokens.every(t => NON_PERSON_SIDE_WORDS.has(t))) return true;
    if (tokens.length >= 2 && (tokens[tokens.length - 1] === 'family' || tokens[tokens.length - 1] === 'household')) {
      return true;
    }
    return false;
  });
}

function detectMembers(text: string, options: ParseOptions = {}, honorific?: string): CompoundDetectionResult {
  const locale = options.locale ?? 'en';
  const matches = connectorMatches(text, locale);
  if (!matches.length) {
    return { isCompound: false, confidence: 0, reasons: [] };
  }

  const names = splitMembers(text, locale);
  if (names.some(name => !tokenize(name).some(isNameLikeToken))) {
    return { isCompound: false, confidence: 0, reasons: [] };
  }

  // Spanish single-person double surname with conjunction: "Pablo Ruiz y Picasso"
  // Pattern: 2+ tokens on the left, 1 token on the right, connector is lowercase "y" or "e"
  if (matches.length === 1 && /^[ye]$/.test(matches[0][1]) &&
      tokenize(names[0]).length >= 2 && tokenize(names[1]).length === 1) {
    return { isCompound: false, confidence: 0, reasons: [] };
  }

  // Non-person group phrases ("Research & Development", "Smith & Sons", "Smith Family & Friends")
  if (!honorific && looksLikeNonPersonCompound(names)) {
    return { isCompound: false, isNonPersonGroup: true, confidence: 0, reasons: [] };
  }

  const parts = names.map(name => honorific ? honorific + ' ' + name : name);
  const parsed = parts.map(p => parseMemberTokens(p, options));
  const families = [...new Set(parsed.map(p => p.family?.toLowerCase()).filter(Boolean))];
  const sharedFamily = families.length === 1 && (parsed[parsed.length - 1].family || parsed[0].reversed)
    ? parsed.find(p => p.family)?.family : undefined;
  return {
    isCompound: true,
    confidence: sharedFamily ? 1 : 0.75,
    connector: getConnectorType(matches[0][1]),
    parts,
    sharedFamily,
    reasons: ['COMPOUND_CONNECTOR', ...(sharedFamily ? ['COMPOUND_SHARED_FAMILY' as const] : [])],
  };
}

/**
 * Detect if input is a compound name (multiple people)
 */
export function detectCompound(normalized: string, options: ParseOptions = {}): CompoundDetectionResult {
  const locale = options.locale ?? 'en';
  const reasons: ReasonCode[] = [];

  // First check for paired honorific patterns (Mr. & Mrs., Dr. and Mrs., Prof. & Mrs., M. et Mme, Sr. y Sra.)
  const pairedMatch = detectPairedHonorifics(normalized, locale);
  if (pairedMatch) {
    const remainder = normalized.slice(pairedMatch.matchLength).trim();
    if (remainder) {
      reasons.push('COMPOUND_CONNECTOR', 'COMPOUND_PAIRED_HONORIFIC');

      // Check for inner connector in remainder (e.g., "Mr. & Mrs. John Smith and Jane Doe")
      const innerConnectorMatch = connectorMatches(remainder, locale)[0];
      if (innerConnectorMatch) {
        const connectorIdx = innerConnectorMatch.index!;
        const fullMatch = innerConnectorMatch[0];
        const connector = innerConnectorMatch[1];

        const leftName = remainder.slice(0, connectorIdx).trim();
        const rightName = remainder.slice(connectorIdx + fullMatch.length).trim();

        if (leftName && rightName) {
          const sharedFamily = detectMembers(remainder, options).sharedFamily;
          if (sharedFamily) reasons.push('COMPOUND_SHARED_FAMILY');

          return {
            isCompound: true,
            confidence: sharedFamily ? 1 : 0.75,
            reasons,
            connector: getConnectorType(connector),
            leftPart: `${pairedMatch.first} ${leftName}`.trim(),
            rightPart: `${pairedMatch.second} ${rightName}`.trim(),
            parts: splitMembers(remainder, locale).map((name, index) =>
              index === 0 ? pairedMatch.first + ' ' + name : index === 1 ? pairedMatch.second + ' ' + name : name),
            sharedFamily,
            pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
          };
        }
      }

      // Parse remainder using the unified person parser so "Smith", "van der Berg",
      // "Bill Smith", "John Smith Jr.", and "John Q. Smith" all resolve accurately.
      const parsedRemainder = detectPerson(remainder, options).entity;
      if (parsedRemainder && parsedRemainder.given && parsedRemainder.family) {
        reasons.push('COMPOUND_SHARED_FAMILY');
        return {
          isCompound: true,
          confidence: 1,
          reasons,
          connector: pairedMatch.connector,
          leftPart: `${pairedMatch.first} ${remainder}`,
          rightPart: pairedMatch.second,
          sharedFamily: parsedRemainder.family,
          pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
          pairedPrimaryMember: {
            ...parsedRemainder,
            honorific: pairedMatch.first,
          },
        };
      }

      // Single surname with trailing suffix ("Mr. & Mrs. Smith Jr.")
      if (parsedRemainder && parsedRemainder.given && !parsedRemainder.family && parsedRemainder.suffix) {
        reasons.push('COMPOUND_SHARED_FAMILY');
        return {
          isCompound: true,
          confidence: 0.75,
          reasons,
          connector: pairedMatch.connector,
          leftPart: `${pairedMatch.first} ${remainder}`,
          rightPart: pairedMatch.second,
          sharedFamily: parsedRemainder.given,
          pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
          pairedPrimaryMember: {
            kind: 'person',
            honorific: pairedMatch.first,
            family: parsedRemainder.given,
            familyParts: [parsedRemainder.given],
            suffix: parsedRemainder.suffix,
          },
        };
      }

      // Single surname or particle-only surname ("Mr. & Mrs. Smith", "Mr. & Mrs. van der Berg")
      const sharedFamily = parsedRemainder?.family || remainder;
      reasons.push('COMPOUND_SHARED_FAMILY');
      return {
        isCompound: true,
        confidence: 0.75,
        reasons,
        connector: pairedMatch.connector,
        leftPart: pairedMatch.first,
        rightPart: pairedMatch.second,
        sharedFamily,
        pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
      };
    }
  }

  const pluralMatch = detectPluralHonorific(normalized, locale);
  if (pluralMatch) {
    const result = detectMembers(pluralMatch.remainder, options, pluralMatch.singular);
    if (result.isCompound) {
      result.reasons.push('COMPOUND_PLURAL_HONORIFIC');
      return { ...result, pluralHonorific: pluralMatch.plural, singularHonorific: pluralMatch.singular };
    }
  }

  return detectMembers(normalized, options);
}

function parseCompoundMember(
  text: string,
  raw: string,
  sharedFamily?: string,
  inheritedHonorific?: string,
  options: ParseOptions = {}
): PersonName | UnknownName {
  const locale = options.locale ?? 'en';
  const meta: ParseMeta = {
    raw,
    normalized: text,
    confidence: 0.5,
    reasons: [],
    locale,
  };

  if (!text.trim()) {
    return { kind: 'unknown', text, meta };
  }

  const parsed = parseMemberTokens(text, options);
  const honorific = parsed.honorific || inheritedHonorific;

  let family = parsed.family;
  if (!family && sharedFamily) {
    family = sharedFamily;
  }

  const familyParts = family?.split(/\s+/).filter(Boolean);
  let particles = parsed.particles;
  if (!particles && familyParts && familyParts.length > 1) {
    const derived = extractParticles(familyParts);
    if (derived.length > 0) particles = derived;
  }

  return {
    kind: 'person',
    honorific,
    given: parsed.given,
    middle: parsed.middle,
    additionalGiven: parsed.middle,
    fullGiven: parsed.fullGiven,
    pronouns: parsed.pronouns,
    annotations: parsed.annotations,
    nickname: parsed.nickname,
    particles,
    reversed: parsed.reversed,
    family,
    familyParts,
    suffix: parsed.suffix,
    meta,
  };
}

/**
 * Build a complete CompoundName entity
 */
export function buildCompoundEntity(
  result: CompoundDetectionResult,
  raw: string,
  normalized: string,
  options: ParseOptions = {},
  extraReasons: ReasonCode[] = []
): CompoundName {
  const locale = options.locale ?? 'en';
  const reasons = Array.from(new Set([...result.reasons, ...extraReasons]));
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: result.confidence,
    reasons,
    locale,
  };

  if (result.parts) {
    return {
      kind: 'compound',
      connector: result.connector || 'unknown',
      sharedFamily: result.sharedFamily,
      members: result.parts.map(text => parseCompoundMember(text, text, result.sharedFamily, undefined, options)),
      meta,
    };
  }

  const members: Array<PersonName | UnknownName> = [];
  const sharedFamilyParts = result.sharedFamily?.split(/\s+/).filter(Boolean);
  const sharedParticles = sharedFamilyParts && sharedFamilyParts.length > 1
    ? extractParticles(sharedFamilyParts)
    : [];

  if (result.pairedPrimaryMember && result.pairedHonorifics) {
    const primary = result.pairedPrimaryMember;
    members.push({
      ...primary,
      meta: {
        raw: result.leftPart || raw,
        normalized: result.leftPart || normalized,
        confidence: 0.75,
        reasons: [],
        locale,
      },
    });
    members.push({
      kind: 'person',
      honorific: result.pairedHonorifics.second,
      family: result.sharedFamily,
      familyParts: sharedFamilyParts,
      particles: sharedParticles.length > 0 ? sharedParticles : undefined,
      meta: {
        raw: result.pairedHonorifics.second,
        normalized: result.pairedHonorifics.second,
        confidence: 0.5,
        reasons: [],
        locale,
      },
    });
    return {
      kind: 'compound',
      connector: result.connector || 'unknown',
      members,
      sharedFamily: result.sharedFamily,
      meta,
    };
  }

  if (result.leftPart) {
    const inheritedHonorific = result.pairedHonorifics?.first || result.singularHonorific;
    const leftText = result.leftPart;
    const isJustHonorific = inheritedHonorific &&
      leftText.toLowerCase().replace(/\./g, '') === inheritedHonorific.toLowerCase().replace(/\./g, '');
    const hasOwnHonorific = SINGLE_HONORIFIC_RE.test(leftText);

    if (isJustHonorific) {
      members.push({
        kind: 'person',
        honorific: inheritedHonorific,
        family: result.sharedFamily,
        familyParts: sharedFamilyParts,
        particles: sharedParticles.length > 0 ? sharedParticles : undefined,
        meta: { raw: leftText, normalized: leftText, confidence: 0.5, reasons: [], locale },
      });
    } else {
      members.push(parseCompoundMember(
        leftText,
        leftText,
        result.sharedFamily,
        hasOwnHonorific ? undefined : inheritedHonorific,
        options
      ));
    }
  }

  if (result.rightPart) {
    const rightText = result.rightPart;
    const inheritedHonorific = result.pairedHonorifics?.second || result.singularHonorific;
    const isJustHonorific = inheritedHonorific &&
      rightText.toLowerCase().replace(/\./g, '') === inheritedHonorific.toLowerCase().replace(/\./g, '');
    const hasOwnHonorific = SINGLE_HONORIFIC_RE.test(rightText);

    if (isJustHonorific) {
      members.push({
        kind: 'person',
        honorific: inheritedHonorific,
        family: result.sharedFamily,
        familyParts: sharedFamilyParts,
        particles: sharedParticles.length > 0 ? sharedParticles : undefined,
        meta: { raw: result.rightPart, normalized: rightText, confidence: 0.5, reasons: [], locale },
      });
    } else {
      members.push(parseCompoundMember(
        rightText || result.rightPart,
        result.rightPart,
        result.sharedFamily,
        hasOwnHonorific ? undefined : inheritedHonorific,
        options
      ));
    }
  }

  return {
    kind: 'compound',
    connector: result.connector || 'unknown',
    members,
    sharedFamily: result.sharedFamily,
    meta,
  };
}
