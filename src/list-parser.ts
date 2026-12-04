/**
 * Recipient list parsing for To/CC lines and bulk input
 */

import type { ParsedRecipient, ParseListOptions, ReasonCode } from './types';
import { classifyName } from './classifier';
import { extractEmail, hasEmail } from './email-extractor';
import { isNameLikeToken } from './normalize';
import { scanDelimiters } from './delimiters';
import {
  extractPrefixes,
  looksLikeKnownOrHeuristicSuffix,
  looksLikeUnknownPostNominalChunk,
} from './person-parts';
import { matchLegalForm } from './data/legal-forms';
import { isParticle, isMultiWordParticle } from './data/particles';
import { isCommonFirstName } from './data/surnames';

const HEADER_PREFIX_RE = /^(To|Cc|Bcc|From):\s*/i;

/**
 * Check if the current position is inside the query parameters of an unbracketed mailto: URI
 * (e.g., "mailto:john@example.com?subject=Hello, World").
 */
function isInsideMailtoQuery(segmentBefore: string): boolean {
  const trimmed = segmentBefore.trim();
  return /^mailto:[^\s?]+\?/i.test(trimmed);
}

/**
 * Split a recipient list into individual recipients.
 *
 * Supports:
 * - Semicolon separator (Outlook default, strong)
 * - Comma separator (weak, context-aware)
 * - Newline separator (\n, \r\n, \r)
 *
 * Respects:
 * - Quoted strings and angle/square/paren brackets
 * - Unbracketed mailto: query strings
 * - Reversed names ("Smith, John", "Smith, John, Jr.", "van der Berg, Jan")
 * - Organization comma-legal forms ("Microsoft, Inc.")
 */
function splitRecipients(input: string, protectedAt: boolean[], locale: string): string[] {
  const results: string[] = [];
  let start = 0;

  for (let i = 0; i < input.length; i++) {
    if (protectedAt[i]) continue;
    const char = input[i];

    if (char === '\r') {
      results.push(input.slice(start, i));
      if (input[i + 1] === '\n') i++;
      start = i + 1;
      continue;
    }

    if (char === '\n') {
      results.push(input.slice(start, i));
      start = i + 1;
      continue;
    }

    const before = input.slice(start, i);
    const after = input.slice(i + 1);
    if (char === ';') {
      // Only treat ';' as part of an unbracketed mailto: query when there is no whitespace after ';'
      // and the following chunk does not contain another email address (so "mailto:a@x.com?subject=Hi; bob@x.com" splits).
      const nextSemiChunk = after.split(/[;\r\n]/)[0];
      if (isInsideMailtoQuery(before) && !/^\s/.test(after) && !hasEmail(nextSemiChunk)) {
        continue;
      }
      results.push(before);
      start = i + 1;
      continue;
    }

    if (char === ',') {
      const nextCommaChunk = after.split(/[,;\r\n]/)[0];
      if (isInsideMailtoQuery(before) && !hasEmail(nextCommaChunk)) continue;
      if (!isReversedNameComma(before, after, locale)) {
        results.push(before);
        start = i + 1;
      }
    }
  }

  results.push(input.slice(start));
  return results.map(r => r.trim().replace(HEADER_PREFIX_RE, '').trim()).filter(Boolean);
}

/**
 * Check if a comma is part of a single entity (reversed name, trailing suffix, or comma-legal org)
 * rather than a list separator between recipients.
 */
function isReversedNameComma(before: string, after: string, locale: string = 'en'): boolean {
  const beforeClean = before.trim().replace(HEADER_PREFIX_RE, '').trim();
  const afterTrimmed = after.trim();

  if (!beforeClean || !afterTrimmed) return false;

  // A completed mailbox cannot be the surname portion of a reversed name.
  if (hasEmail(beforeClean)) return false;

  // If there's an email in the immediate next chunk, it's a new recipient.
  const exactNextChunk = afterTrimmed.split(/[,;\r\n]/)[0].trim();
  if (hasEmail(exactNextChunk)) {
    return false;
  }

  // If the text immediately after the comma is a legal form (e.g., "Inc." in "Microsoft, Inc."),
  // keep the comma with the organization name.
  if (matchLegalForm(exactNextChunk)) {
    return true;
  }

  const beforeTokens = beforeClean.split(/[\s,]+/).filter(Boolean);
  if (beforeTokens.length === 0) return false;

  // If the token immediately before the comma is a legal suffix ("Microsoft, Inc., Bob"), force split!
  const lastBeforeToken = beforeTokens[beforeTokens.length - 1];
  if (lastBeforeToken && matchLegalForm(lastBeforeToken)) {
    return false;
  }

  // Check if the immediate next chunk is a person suffix (Jr., Sr., III, PhD, M.Sc., PMP, OBE, etc.)
  const nextWords = exactNextChunk.split(/\s+/).filter(Boolean);
  const firstNextWord = nextWords[0];
  if (firstNextWord && (
    looksLikeKnownOrHeuristicSuffix(firstNextWord, locale) ||
    looksLikeKnownOrHeuristicSuffix(exactNextChunk, locale) ||
    looksLikeUnknownPostNominalChunk(exactNextChunk)
  )) {
    return true;
  }

  // If `before` already contains a comma (e.g. "Smith, John" followed by ", Jane Doe")
  // and `after` is NOT a suffix or legal form, then `before` is already a complete reversed name -> split!
  if (beforeClean.includes(',')) {
    return false;
  }

  const afterTokens = exactNextChunk.split(/\s+/).filter(Boolean);
  const firstAfter = extractPrefixes([...afterTokens], {}, locale)[0];
  if (!firstAfter || !isNameLikeToken(firstAfter)) {
    return false;
  }

  // Single-token left ("Smith, John", "Smith, Dr. John", "Smith, John Q.") -> reversed name
  if (beforeTokens.length === 1) {
    return true;
  }

  // Multi-token left with a lowercase or multi-word surname particle ("van der Berg, Jan", "Van der Berg, Dr. Jan")
  // Note: capitalized single "Van" in "Van Morrison, Bob Dylan" is a given name, not a reversed particle.
  if (beforeTokens.length <= 3 && (
    (isParticle(beforeTokens[0]) && beforeTokens[0] === beforeTokens[0].toLowerCase()) ||
    isMultiWordParticle(beforeTokens) !== null
  )) {
    return true;
  }

  // Multi-token left (e.g., "García Márquez, Gabriel") with a SINGLE-token right -> reversed compound surname
  // Split if the first token is a common first name (e.g., "John Smith, Bob").
  if (beforeTokens.length === 2 && afterTokens.length === 1 &&
      !beforeTokens[0].includes('.') && !isCommonFirstName(beforeTokens[0])) {
    return true;
  }

  // Two multi-word segments (e.g., "Jane Doe, Alice Johnson", "Dr. Alice Johnson, Dr. Jane Doe",
  // "First National Bank, Jane Doe") -> default to splitting as separate recipients
  return false;
}

/**
 * Parse a recipient list (To/CC line or bulk input)
 *
 * @param input - The recipient list string
 * @param options - Parsing options
 * @returns Array of parsed recipients
 */
export function parseNameList(
  input: string,
  options: ParseListOptions = {}
): ParsedRecipient[] {
  if (!input || typeof input !== 'string') {
    return [];
  }

  const { protectedAt, warnings } = scanDelimiters(input);
  if (warnings.length) {
    // Keep every address in raw; extracting just one would silently lose recipients.
    return [{
      raw: input,
      meta: {
        confidence: 0,
        reasons: [],
        warnings: warnings.map(w => w.message),
        warningCodes: ['MALFORMED_RECIPIENT'],
        warningDetails: warnings,
      },
    }];
  }

  const locale = options.locale ?? 'en';
  const recipients = splitRecipients(input, protectedAt, locale);
  const results: ParsedRecipient[] = [];

  for (const recipientRaw of recipients) {
    const reasons: ReasonCode[] = [];
    const emailResult = extractEmail(recipientRaw);

    if (emailResult) {
      const displayName = emailResult.displayName;
      reasons.push('HAS_EMAIL_OR_HANDLE');

      if (displayName) {
        const entity = classifyName(displayName, options);
        results.push({
          raw: recipientRaw,
          display: entity,
          email: emailResult.email,
          addressRaw: emailResult.addressRaw,
          meta: {
            confidence: entity.meta.confidence,
            confidenceDetail: entity.meta.confidenceDetail,
            reasons: Array.from(new Set([...reasons, ...entity.meta.reasons])),
            warnings: entity.meta.warnings,
            warningCodes: entity.meta.warningCodes,
            warningDetails: entity.meta.warningDetails,
          },
        });
      } else {
        results.push({
          raw: recipientRaw,
          email: emailResult.email,
          addressRaw: emailResult.addressRaw,
          meta: {
            confidence: 0.5,
            reasons,
          },
        });
      }
    } else {
      const entity = classifyName(recipientRaw, options);
      if (/@|mailto:|smtp:/i.test(recipientRaw)) {
        const warning = { code: 'INVALID_EMAIL' as const, message: 'Could not extract one complete mailbox; review the original input.' };
        entity.meta.confidence = 0.25;
        entity.meta.warnings = [...(entity.meta.warnings ?? []), warning.message];
        entity.meta.warningCodes = [...(entity.meta.warningCodes ?? []), warning.code];
        entity.meta.warningDetails = [...(entity.meta.warningDetails ?? []), warning];
      }
      results.push({
        raw: recipientRaw,
        display: entity,
        meta: {
          confidence: entity.meta.confidence,
          confidenceDetail: entity.meta.confidenceDetail,
          reasons: entity.meta.reasons,
          warnings: entity.meta.warnings,
          warningCodes: entity.meta.warningCodes,
          warningDetails: entity.meta.warningDetails,
        },
      });
    }
  }

  return results;
}
