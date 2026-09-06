/**
 * Compound name detection module (multi-person in one field)
 *
 * Handles patterns like:
 * - "Bob & Mary Smith" (shared surname)
 * - "Mr. & Mrs. Smith" (paired honorifics)
 * - "Dr. Bill and Mrs. Mary Smith" (mixed honorifics)
 * - "Drs. John and Jane Doe" (plural honorific)
 * - "Bill & Dr. Mary Smith" (honorific on second person)
 * - "Smith, Bill & Mary" (reversed format)
 */

import type { CompoundName, CompoundConnector, PersonName, UnknownName, ReasonCode, Confidence, ParseMeta } from '../types';
import { tokenize, isNameLikeToken } from '../normalize';
import { detectPerson } from './person';
import { PERSON_HONORIFIC_RE } from '../person-parts';
import { scanDelimiters } from '../delimiters';

/**
 * Extended compound connectors (beyond basic types)
 */
export type ExtendedConnector = CompoundConnector | ';' | '|' | '/';

/**
 * Paired honorific patterns that indicate a compound name
 * Format: [firstHonorific, secondHonorific]
 */
const PAIRED_HONORIFIC_PATTERNS: Array<{ pattern: RegExp; first: string; second: string }> = [
  { pattern: /^mr\.?\s*[&+]\s*mrs\.?/i, first: 'Mr.', second: 'Mrs.' },
  { pattern: /^mr\.?\s+and\s+mrs\.?/i, first: 'Mr.', second: 'Mrs.' },
  { pattern: /^mr\.?\s*[&+]\s*ms\.?/i, first: 'Mr.', second: 'Ms.' },
  { pattern: /^mr\.?\s+and\s+ms\.?/i, first: 'Mr.', second: 'Ms.' },
  { pattern: /^mr\.?\s*[&+]\s*mr\.?/i, first: 'Mr.', second: 'Mr.' },
  { pattern: /^mr\.?\s+and\s+mr\.?/i, first: 'Mr.', second: 'Mr.' },
  { pattern: /^mrs\.?\s*[&+]\s*mrs\.?/i, first: 'Mrs.', second: 'Mrs.' },
  { pattern: /^mrs\.?\s+and\s+mrs\.?/i, first: 'Mrs.', second: 'Mrs.' },
  { pattern: /^ms\.?\s*[&+]\s*ms\.?/i, first: 'Ms.', second: 'Ms.' },
  { pattern: /^ms\.?\s+and\s+ms\.?/i, first: 'Ms.', second: 'Ms.' },
  { pattern: /^dr\.?\s*[&+]\s*mrs\.?/i, first: 'Dr.', second: 'Mrs.' },
  { pattern: /^dr\.?\s+and\s+mrs\.?/i, first: 'Dr.', second: 'Mrs.' },
  { pattern: /^dr\.?\s*[&+]\s*mr\.?/i, first: 'Dr.', second: 'Mr.' },
  { pattern: /^dr\.?\s+and\s+mr\.?/i, first: 'Dr.', second: 'Mr.' },
  { pattern: /^dr\.?\s*[&+]\s*ms\.?/i, first: 'Dr.', second: 'Ms.' },
  { pattern: /^dr\.?\s+and\s+ms\.?/i, first: 'Dr.', second: 'Ms.' },
  { pattern: /^dr\.?\s*[&+]\s*dr\.?/i, first: 'Dr.', second: 'Dr.' },
  { pattern: /^dr\.?\s+and\s+dr\.?/i, first: 'Dr.', second: 'Dr.' },
];

/**
 * Plural honorifics and their singular equivalents
 */
const PLURAL_HONORIFICS: Record<string, string> = {
  'drs': 'Dr.',
  'drs.': 'Dr.',
  'doctors': 'Dr.',
  'messrs': 'Mr.',
  'messrs.': 'Mr.',
  'messieurs': 'Mr.',
  'mmes': 'Mrs.',
  'mmes.': 'Mrs.',
  'mesdames': 'Mrs.',
  'profs': 'Prof.',
  'profs.': 'Prof.',
  'professors': 'Prof.',
  'revs': 'Rev.',
  'revs.': 'Rev.',
  'reverends': 'Rev.',
};

/**
 * Single honorific pattern for member parsing
 */
const SINGLE_HONORIFIC_RE = PERSON_HONORIFIC_RE;

/**
 * Map connector text to type
 */
function getConnectorType(connector: string): CompoundConnector {
  const lower = connector.toLowerCase().trim();
  if (lower === '&') return '&';
  if (lower === 'and') return 'and';
  if (lower === '+') return '+';
  if (lower === 'et') return 'et';
  // Extended connectors map to 'unknown' for now
  return 'unknown';
}

export interface CompoundDetectionResult {
  isCompound: boolean;
  confidence: Confidence;
  reasons: ReasonCode[];
  connector?: CompoundConnector;
  parts?: string[];
  leftPart?: string;
  rightPart?: string;
  sharedFamily?: string;
  /** For paired honorific patterns */
  pairedHonorifics?: { first: string; second: string };
  /** For plural honorific patterns */
  pluralHonorific?: string;
  /** Singular form of plural honorific */
  singularHonorific?: string;
}

/**
 * Check for paired honorific pattern at start (Mr. & Mrs., etc.)
 */
function detectPairedHonorifics(text: string): { pattern: RegExp; first: string; second: string } | null {
  for (const pair of PAIRED_HONORIFIC_PATTERNS) {
    if (pair.pattern.test(text)) {
      return pair;
    }
  }
  return null;
}

/**
 * Check for plural honorific at start (Drs., Messrs., etc.)
 */
function detectPluralHonorific(text: string): { plural: string; singular: string; remainder: string } | null {
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;

  const firstToken = tokens[0].toLowerCase();
  const singular = Object.prototype.hasOwnProperty.call(PLURAL_HONORIFICS, firstToken) ? PLURAL_HONORIFICS[firstToken] : undefined;

  if (singular) {
    const remainder = tokens.slice(1).join(' ');
    return { plural: tokens[0], singular, remainder };
  }
  return null;
}

/**
 * Parse a single member, extracting honorific and suffix
 */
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

function parseMemberTokens(text: string): ParsedMember {
  const honorific = text.match(SINGLE_HONORIFIC_RE);
  if (honorific && honorific[0].length === text.length) {
    return { honorific: text.trim(), raw: text };
  }
  const parsed = detectPerson(text).entity;
  return { ...parsed, raw: text };
}

/** Only connectors outside quoted nicknames and annotations separate people. */
function connectorMatches(text: string): RegExpMatchArray[] {
  const { protectedAt } = scanDelimiters(text);
  return [...text.matchAll(/(?:^|\s)(&|and|\+|et|;|\||\/)(?=\s|$)/gi)]
    .filter(match => !protectedAt[match.index! + match[0].search(/\S/)]);
}

function splitMembers(text: string): string[] {
  const matches = connectorMatches(text);
  const parts: string[] = [];
  let start = 0;
  for (const match of matches) {
    parts.push(text.slice(start, match.index).trim());
    start = match.index! + match[0].length;
  }
  parts.push(text.slice(start).trim());
  return parts;
}

function detectMembers(text: string, honorific?: string): CompoundDetectionResult {
  const matches = connectorMatches(text);
  const names = splitMembers(text);
  if (!matches.length || names.some(name => !tokenize(name).some(isNameLikeToken))) {
    return { isCompound: false, confidence: 0, reasons: [] };
  }
  const parts = names.map(name => honorific ? honorific + ' ' + name : name);
  const parsed = parts.map(parseMemberTokens);
  const families = [...new Set(parsed.map(p => p.family?.toLowerCase()).filter(Boolean))];
  const sharedFamily = families.length === 1 && (parsed[parsed.length - 1].family || parsed[0].reversed)
    ? parsed.find(p => p.family)?.family : undefined;
  return { isCompound: true, confidence: sharedFamily ? 1 : 0.75,
    connector: getConnectorType(matches[0][1]), parts, sharedFamily,
    reasons: ['COMPOUND_CONNECTOR', ...(sharedFamily ? ['COMPOUND_SHARED_FAMILY' as const] : [])] };
}

/**
 * Detect if input is a compound name (multiple people)
 */
export function detectCompound(normalized: string): CompoundDetectionResult {
  const reasons: ReasonCode[] = [];

  // First check for paired honorific patterns (Mr. & Mrs., Dr. and Mrs., etc.)
  const pairedMatch = detectPairedHonorifics(normalized);
  if (pairedMatch) {
    // Extract remainder after paired honorifics
    const remainder = normalized.replace(pairedMatch.pattern, '').trim();
    const tokens = tokenize(remainder);

    reasons.push('COMPOUND_CONNECTOR');
    reasons.push('COMPOUND_PAIRED_HONORIFIC');

    // Handle "Mr. & Mrs. Smith" (just surname)
    if (tokens.length === 1 && isNameLikeToken(tokens[0])) {
      reasons.push('COMPOUND_SHARED_FAMILY');
      return {
        isCompound: true,
        confidence: 0.75,
        reasons,
        connector: '&',
        leftPart: pairedMatch.first,
        rightPart: pairedMatch.second,
        sharedFamily: tokens[0],
        pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
      };
    }

    // Handle "Mr. & Mrs. Bill Smith" (given + surname, given belongs to first person)
    if (tokens.length === 2 && isNameLikeToken(tokens[0]) && isNameLikeToken(tokens[1])) {
      reasons.push('COMPOUND_SHARED_FAMILY');
      return {
        isCompound: true,
        confidence: 1,
        reasons,
        connector: '&',
        leftPart: `${pairedMatch.first} ${tokens[0]}`,
        rightPart: pairedMatch.second,
        sharedFamily: tokens[1],
        pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
      };
    }

    // Handle "Mr. & Mrs. Bill and Mary Smith" or similar - find connector in remainder
    const innerConnectorMatch = connectorMatches(remainder)[0];
    if (innerConnectorMatch) {
      const connectorIdx = innerConnectorMatch.index!;
      const fullMatch = innerConnectorMatch[0];
      const connector = innerConnectorMatch[1] || innerConnectorMatch[2];

      const leftName = remainder.slice(0, connectorIdx).trim();
      const rightName = remainder.slice(connectorIdx + fullMatch.length).trim();

      if (leftName && rightName) {
        const sharedFamily = detectMembers(remainder).sharedFamily;
        if (sharedFamily) reasons.push('COMPOUND_SHARED_FAMILY');

        return {
          isCompound: true,
          confidence: sharedFamily ? 1 : 0.75,
          reasons,
          connector: getConnectorType(connector),
          leftPart: `${pairedMatch.first} ${leftName}`.trim(),
          rightPart: `${pairedMatch.second} ${rightName}`.trim(),
          parts: splitMembers(remainder).map((name, index) =>
            index === 0 ? pairedMatch.first + ' ' + name : index === 1 ? pairedMatch.second + ' ' + name : name),
          sharedFamily,
          pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
        };
      }
    }

    // Fallback: treat remainder as shared surname
    if (remainder) {
      reasons.push('COMPOUND_SHARED_FAMILY');
      return {
        isCompound: true,
        confidence: 0.75,
        reasons,
        connector: '&',
        leftPart: pairedMatch.first,
        rightPart: pairedMatch.second,
        sharedFamily: remainder,
        pairedHonorifics: { first: pairedMatch.first, second: pairedMatch.second },
      };
    }
  }

  const pluralMatch = detectPluralHonorific(normalized);
  if (pluralMatch) {
    const result = detectMembers(pluralMatch.remainder, pluralMatch.singular);
    if (result.isCompound) {
      result.reasons.push('COMPOUND_PLURAL_HONORIFIC');
      return { ...result, pluralHonorific: pluralMatch.plural, singularHonorific: pluralMatch.singular };
    }
  }
  return detectMembers(normalized);
}

/**
 * Parse a compound member into a basic person or unknown entity
 */
function parseCompoundMember(
  text: string,
  raw: string,
  sharedFamily?: string,
  inheritedHonorific?: string,
  locale: string = 'en'
): PersonName | UnknownName {
  const meta: ParseMeta = {
    raw,
    normalized: text,
    confidence: 0.5,
    reasons: [],
    locale,
  };

  if (!text.trim()) {
    return {
      kind: 'unknown',
      text,
      meta,
    };
  }

  const parsed = parseMemberTokens(text);

  // Use inherited honorific if none extracted
  const honorific = parsed.honorific || inheritedHonorific;

  // Determine family name
  let family = parsed.family;
  if (!family && sharedFamily) {
    family = sharedFamily;
  }

  // If we have both given and family from parsing, and shared family was provided,
  // the parsed family might actually be the shared one - check if they match
  if (parsed.family && sharedFamily && parsed.family.toLowerCase() === sharedFamily.toLowerCase()) {
    // Good, family matches shared
  } else if (parsed.family && sharedFamily) {
    // Parsed family differs from shared - use parsed family
    family = parsed.family;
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
    particles: parsed.particles,
    reversed: parsed.reversed,
    family,
    familyParts: family?.split(/\s+/),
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
  locale: string = 'en'
): CompoundName {
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: result.confidence,
    reasons: result.reasons,
    locale,
  };

  if (result.parts) {
    return { kind: 'compound', connector: result.connector || 'unknown', sharedFamily: result.sharedFamily,
      members: result.parts.map(text => parseCompoundMember(text, text, result.sharedFamily, undefined, locale)), meta };
  }

  // Parse members
  const members: Array<PersonName | UnknownName> = [];

  if (result.leftPart) {
    // For paired honorifics, check if leftPart IS the honorific itself
    const inheritedHonorific = result.pairedHonorifics?.first || result.singularHonorific;
    const leftText = result.leftPart;

    // Check if leftPart IS just the honorific (e.g., "Mr." from "Mr. & Mrs. Smith")
    const isJustHonorific = inheritedHonorific &&
      leftText.toLowerCase().replace(/\./g, '') === inheritedHonorific.toLowerCase().replace(/\./g, '');

    // Check if leftPart already starts with an honorific followed by name
    const hasOwnHonorific = SINGLE_HONORIFIC_RE.test(leftText);

    if (isJustHonorific) {
      // leftPart is just the honorific, create member with only honorific and shared family
      members.push({
        kind: 'person',
        honorific: inheritedHonorific,
        family: result.sharedFamily,
        meta: {
          raw: leftText,
          normalized: leftText,
          confidence: 0.5,
          reasons: [],
          locale,
        },
      });
    } else {
      members.push(parseCompoundMember(
        leftText,
        leftText,
        result.sharedFamily,
        hasOwnHonorific ? undefined : inheritedHonorific,
        locale
      ));
    }
  }

  if (result.rightPart) {
    // Parse the complete member before applying inherited fields.
    const rightText = result.rightPart;

    // For paired honorifics, inherit second honorific if not already present
    const inheritedHonorific = result.pairedHonorifics?.second || result.singularHonorific;

    // Check if rightText IS just the honorific (e.g., "Mrs." from "Mr. & Mrs. Smith")
    const isJustHonorific = inheritedHonorific &&
      rightText.toLowerCase().replace(/\./g, '') === inheritedHonorific.toLowerCase().replace(/\./g, '');

    // Check if rightText already starts with an honorific followed by name
    const hasOwnHonorific = SINGLE_HONORIFIC_RE.test(rightText);

    if (isJustHonorific) {
      // rightText is just the honorific, create member with only honorific and shared family
      members.push({
        kind: 'person',
        honorific: inheritedHonorific,
        family: result.sharedFamily,
        meta: {
          raw: result.rightPart,
          normalized: rightText,
          confidence: 0.5,
          reasons: [],
          locale,
        },
      });
    } else {
      members.push(parseCompoundMember(
        rightText || result.rightPart,
        result.rightPart,
        result.sharedFamily,
        hasOwnHonorific ? undefined : inheritedHonorific,
        locale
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
