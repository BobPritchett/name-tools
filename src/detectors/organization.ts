/**
 * Organization detection module
 */

import type { OrganizationName, ReasonCode, Confidence, ParseMeta, ParsedName } from '../types';
import { extractPrefixes } from '../person-parts';
import { isNameLikeToken, stripAnnotationsForClassification, stripCareOfClause, tokenize } from '../normalize';
import { extractLegalSuffix, COMMA_LEGAL_RE } from '../data/legal-forms';
import {
  matchInstitutionPhrase,
  matchTerminalOrganizationNoun,
  hasDbaPattern,
  hasCareOfPattern,
  extractDba,
} from '../data/institutions';

export interface OrgDetectionResult {
  isOrg: boolean;
  confidence: Confidence;
  reasons: ReasonCode[];
  entity?: Omit<OrganizationName, 'meta'>;
}

/**
 * Detect if input is an organization.
 * Highest priority classifier — organizations override all other types.
 * Strips outer annotations and trailing c/o clauses non-destructively before matching.
 */
export function detectOrganization(normalized: string, locale: string = 'en'): OrgDetectionResult {
  const reasons: ReasonCode[] = [];
  let confidence: Confidence = 0.5;
  let legalSuffixRaw: string | undefined;
  let legalForm: OrganizationName['legalForm'];
  let organizationTermRaw: string | undefined;
  let organizationTermKind: string | undefined;
  let aka: string[] | undefined;

  const hadDba = hasDbaPattern(normalized);
  const hadCareOf = hasCareOfPattern(normalized);

  // Strip c/o clause and outer annotations (unless d/b/a is inside parens, e.g. "Rocket Rentals (d/b/a Acme LLC)")
  const careOfStripped = stripCareOfClause(normalized).main;
  const cleanForMatching = hadDba ? careOfStripped : stripAnnotationsForClassification(careOfStripped);
  let baseName = cleanForMatching || normalized;

  // Check for d/b/a pattern first so parenthesized "(d/b/a ...)" isn't lost
  if (hadDba) {
    reasons.push('ORG_DBA');
    confidence = Math.max(confidence, 0.75) as Confidence;

    const dbaResult = extractDba(careOfStripped);
    if (dbaResult) {
      baseName = dbaResult.primary;
      aka = [dbaResult.aka];
    }
  }

  // Check for legal suffix (strongest signal) on the clean primary text
  const legalTarget = hadDba ? baseName : cleanForMatching;
  const legalSuffixResult = extractLegalSuffix(legalTarget);
  if (legalSuffixResult) {
    reasons.push('ORG_LEGAL_SUFFIX');
    confidence = 1;
    baseName = legalSuffixResult.baseName;
    legalSuffixRaw = legalSuffixResult.suffix;
    legalForm = legalSuffixResult.legalForm;

    if (COMMA_LEGAL_RE.test(legalTarget)) {
      reasons.push('ORG_COMMA_LEGAL');
    }
  }

  // Check for institution phrases
  const institutionMatch = matchInstitutionPhrase(cleanForMatching);
  if (institutionMatch) {
    reasons.push('ORG_INSTITUTION_PHRASE');
    confidence = Math.max(confidence, institutionMatch.strong ? 0.75 : 0.5) as Confidence;
    if (!legalForm) {
      legalForm = institutionMatch.legalForm;
    }
  }

  // Check for terminal organization nouns (requires at least 2 tokens)
  const terminalNounMatch = matchTerminalOrganizationNoun(cleanForMatching);
  if (terminalNounMatch) {
    reasons.push('ORG_TERMINAL_NOUN');
    confidence = Math.max(confidence, 0.75) as Confidence;
    organizationTermRaw = terminalNounMatch.raw;
    organizationTermKind = terminalNounMatch.kind;
  }

  // Church and Temple also occur as surnames. A person honorific plus a short
  // name is stronger evidence than these ambiguous institution words alone.
  const personParts: ParsedName = {};
  const nameTokens = extractPrefixes(tokenize(cleanForMatching), personParts, locale);
  if (!legalSuffixResult && personParts.prefix && nameTokens.length >= 2 &&
      nameTokens.length <= 3 && nameTokens.every(isNameLikeToken) &&
      /^(church|temple)$/i.test(nameTokens[nameTokens.length - 1]) &&
      !/\b(bank|university|college|hospital|clinic|ministry|department)\b/i.test(cleanForMatching)) {
    return { isOrg: false, confidence: 0, reasons: [] };
  }

  // Record c/o if present alongside stronger org signals
  if (hadCareOf && reasons.length > 0) {
    reasons.push('ORG_CARE_OF');
  }

  const isOrg = reasons.some(r =>
    r === 'ORG_LEGAL_SUFFIX' ||
    r === 'ORG_INSTITUTION_PHRASE' ||
    r === 'ORG_TERMINAL_NOUN' ||
    r === 'ORG_DBA'
  );

  if (!isOrg) {
    return { isOrg: false, confidence: 0, reasons: [] };
  }

  return {
    isOrg: true,
    confidence,
    reasons,
    entity: {
      kind: 'organization',
      baseName: baseName || cleanForMatching || normalized,
      legalForm,
      legalSuffixRaw,
      organizationTermRaw,
      organizationTermKind,
      aka,
    },
  };
}

/**
 * Build a complete OrganizationName entity
 */
export function buildOrganizationEntity(
  result: OrgDetectionResult,
  raw: string,
  normalized: string,
  locale: string = 'en',
  extraReasons: ReasonCode[] = []
): OrganizationName {
  const reasons = Array.from(new Set([...result.reasons, ...extraReasons]));
  const meta: ParseMeta = {
    raw,
    normalized,
    confidence: result.confidence,
    reasons,
    locale,
  };

  return {
    kind: 'organization',
    baseName: result.entity?.baseName || normalized,
    legalForm: result.entity?.legalForm,
    legalSuffixRaw: result.entity?.legalSuffixRaw,
    organizationTermRaw: result.entity?.organizationTermRaw,
    organizationTermKind: result.entity?.organizationTermKind,
    aka: result.entity?.aka,
    meta,
  };
}
