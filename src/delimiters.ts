import type { ParseWarning } from './types';

/** Leading-apostrophe particles such as Dutch "'t Hooft", "'s-Gravesande", "'n" */
const LEADING_APOSTROPHE_PARTICLE_RE = /^['\u2018](?:t(?:\s|$)|s-|n(?:\s|$))/i;

/** Mark quoted/bracketed text without changing offsets in the original input. */
export function scanDelimiters(text: string): { protectedAt: boolean[]; warnings: ParseWarning[] } {
  const protectedAt: boolean[] = [];
  const warnings: ParseWarning[] = [];
  const stack: Array<{ close: string; index: number }> = [];
  let quote: { close: string; index: number; single: boolean } | undefined;
  const warn = (index: number) => warnings.push({
    code: 'MALFORMED_RECIPIENT', message: 'Unmatched or misplaced delimiter; review the original input.',
    token: text[index], index,
  });

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    protectedAt[i] = !!quote || stack.length > 0;
    if (quote) {
      protectedAt[i] = true;
      if (char === '\\' && i + 1 < text.length) {
        protectedAt[++i] = true;
      } else if (char === quote.close && (!quote.single || !/[\p{L}\p{M}]/u.test(text[i + 1] ?? ''))) {
        quote = undefined;
      }
      continue;
    }
    if (char === '\u201d') {
      protectedAt[i] = true;
      warn(i);
      continue;
    }
    const single = char === "'" || char === '\u2018';
    const isLeadingParticle = single && LEADING_APOSTROPHE_PARTICLE_RE.test(text.slice(i));
    const opensQuote = char === '"' || char === '\u201c' ||
      single && !isLeadingParticle && (i === 0 || /[\s,;(<]/.test(text[i - 1])) && !/^[^\s<>]*@/.test(text.slice(i));
    // Apostrophes inside an angle address are ordinary local-part characters.
    if (opensQuote && (!single || stack[stack.length - 1]?.close !== '>')) {
      quote = { close: char === '\u201c' ? '\u201d' : char === '\u2018' ? '\u2019' : char, index: i, single };
      protectedAt[i] = true;
      continue;
    }
    const close = char === '(' ? ')' : char === '[' ? ']' : char === '<' ? '>' : undefined;
    if (close) {
      stack.push({ close, index: i });
      protectedAt[i] = true;
    } else if (char === ')' || char === ']' || char === '>') {
      protectedAt[i] = true;
      if (stack[stack.length - 1]?.close === char) stack.pop();
      else warn(i);
    }
  }
  if (quote) warn(quote.index);
  for (const item of stack) warn(item.index);
  return { protectedAt, warnings };
}
