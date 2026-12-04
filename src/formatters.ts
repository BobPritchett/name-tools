import { entityToLegacy, parsePersonName, parseName } from './parsers';
import { getLocaleProfile } from './locale';
import { matchLeadingFamilyParticle } from './data/particles';
import type {
  NameFormatOptions,
  NamePreset,
  ParsedName,
  ParsedNameEntity,
  PersonName as PersonNameEntity,
  OrganizationName,
  FamilyName,
  CompoundName,
  UnknownName,
  RejectedName,
} from './types';

// Type for any input that formatName can accept
type FormatInput = string | ParsedName | ParsedNameEntity;

type ResolvedOptions = Required<
  Pick<
    NameFormatOptions,
    | 'preset'
    | 'typography'
    | 'noBreak'
    | 'join'
    | 'conjunction'
    | 'oxfordComma'
    | 'shareLastName'
    | 'sharePrefix'
    | 'shareSuffix'
    | 'prefer'
    | 'middle'
    | 'prefix'
    | 'suffix'
    | 'order'
    | 'prefixForm'
    | 'suffixForm'
    | 'capitalization'
    | 'punctuation'
    | 'apostrophes'
    | 'particleFiling'
  >
> & {
  locale: string;
  explicitConjunction: boolean;
};

type SpaceToken = {
  SP: string;
  NBSP: string;
  NNBSP: string;
};

type RenderedPersonParts = {
  prefixText?: string;
  givenText?: string;
  lastText?: string;
  suffixText?: string;
  fullText: string;
};

const DEFAULTS: Required<Pick<NameFormatOptions, 'preset' | 'typography' | 'noBreak' | 'join' | 'shareLastName' | 'sharePrefix' | 'shareSuffix' | 'particleFiling'>> =
  {
    preset: 'display',
    typography: 'plain',
    noBreak: 'none',
    join: 'none',
    shareLastName: 'whenSame',
    sharePrefix: 'auto',
    shareSuffix: 'auto',
    particleFiling: 'include',
  };

const PRESET_DEFAULTS: Record<
  NamePreset,
  Required<Pick<NameFormatOptions, 'prefix' | 'prefer' | 'middle' | 'suffix' | 'order'>>
> = {
  display: { prefix: 'omit', prefer: 'auto', middle: 'none', suffix: 'auto', order: 'given-family' },
  indexName: { prefix: 'omit', prefer: 'first', middle: 'full', suffix: 'auto', order: 'family-given' },
  preferredDisplay: { prefix: 'omit', prefer: 'nickname', middle: 'none', suffix: 'auto', order: 'given-family' },
  informal: { prefix: 'omit', prefer: 'first', middle: 'none', suffix: 'omit', order: 'given-family' },
  firstOnly: { prefix: 'omit', prefer: 'first', middle: 'none', suffix: 'omit', order: 'given-family' },
  preferredFirst: { prefix: 'omit', prefer: 'nickname', middle: 'none', suffix: 'omit', order: 'given-family' },
  formalFull: { prefix: 'include', prefer: 'first', middle: 'full', suffix: 'include', order: 'given-family' },
  formalShort: { prefix: 'include', prefer: 'first', middle: 'none', suffix: 'omit', order: 'given-family' },
  expandedFull: { prefix: 'include', prefer: 'fullGiven', middle: 'none', suffix: 'include', order: 'given-family' },
  alphabetical: { prefix: 'omit', prefer: 'first', middle: 'initial', suffix: 'auto', order: 'family-given' },
  library: { prefix: 'omit', prefer: 'first', middle: 'initial', suffix: 'auto', order: 'family-given' },
  initialed: { prefix: 'omit', prefer: 'first', middle: 'initial', suffix: 'omit', order: 'given-family' },
};

function normalizeCollapseSpaces(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function normalizeTrim(value: string): string {
  return value.trim();
}

function getSpaceTokens(): SpaceToken {
  return { SP: ' ', NBSP: '\u00A0', NNBSP: '\u202F' };
}

/**
 * Escape HTML-unsafe characters in name parts when output is 'html'.
 * This prevents XSS when consumers insert formatName output via innerHTML.
 */
function escapeForHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveOptions(options?: NameFormatOptions, fallbackLocale?: string): ResolvedOptions {
  const preset = options?.preset ?? DEFAULTS.preset;
  const base = PRESET_DEFAULTS[preset];
  const profile = getLocaleProfile(options?.locale ?? fallbackLocale);
  return {
    preset,
    locale: profile.language,
    typography: options?.typography ?? DEFAULTS.typography,
    noBreak: options?.noBreak ?? DEFAULTS.noBreak,
    join: options?.join ?? DEFAULTS.join,
    conjunction: options?.conjunction ?? profile.conjunction,
    explicitConjunction: options?.conjunction !== undefined,
    oxfordComma: options?.oxfordComma ?? profile.oxfordComma,
    shareLastName: options?.shareLastName ?? DEFAULTS.shareLastName,
    sharePrefix: options?.sharePrefix ?? DEFAULTS.sharePrefix,
    shareSuffix: options?.shareSuffix ?? DEFAULTS.shareSuffix,
    prefer: options?.prefer ?? base.prefer,
    middle: options?.middle ?? base.middle,
    prefix: options?.prefix ?? base.prefix,
    suffix: options?.suffix ?? base.suffix,
    order: options?.order ?? base.order,

    prefixForm: options?.prefixForm ?? 'short',
    suffixForm: options?.suffixForm ?? 'short',
    capitalization: options?.capitalization ?? 'canonical',
    punctuation: options?.punctuation ?? 'canonical',
    apostrophes: options?.apostrophes ?? 'canonical',
    particleFiling: options?.particleFiling ?? DEFAULTS.particleFiling,
  };
}

function toWords(value: string): string[] {
  return value.split(/\s+/).map(w => w.trim()).filter(Boolean);
}

function toInitial(word: string): string | undefined {
  const w = word.trim();
  if (!w) return undefined;
  return w.charAt(0).toUpperCase() + '.';
}

function resolveGiven(parsed: ParsedName, prefer: ResolvedOptions['prefer']): string | undefined {
  const first = parsed.first ? normalizeTrim(parsed.first) : undefined;
  const fullGiven = parsed.fullGiven ? normalizeTrim(parsed.fullGiven) : undefined;
  const nickname = parsed.nickname ? normalizeTrim(parsed.nickname) : undefined;
  const preferredGiven = parsed.preferredGiven ? normalizeTrim(parsed.preferredGiven) : undefined;

  if (prefer === 'nickname') return preferredGiven ?? nickname ?? first;
  if (prefer === 'fullGiven') return fullGiven ?? first ?? nickname;
  if (prefer === 'first') return first ?? nickname;

  // prefer === 'auto'
  return first ?? nickname;
}

function resolvePrefix(parsed: ParsedName, prefixMode: ResolvedOptions['prefix'], o: ResolvedOptions): string | undefined {
  if (prefixMode === 'omit') return undefined;
  const renderedFromTokens = renderAffixTokens(parsed.prefixTokens, 'prefix', o);
  if (renderedFromTokens) return renderedFromTokens;

  const prefix = parsed.prefix ? normalizeCollapseSpaces(parsed.prefix) : undefined;
  if (!prefix) return undefined;
  return applyCapitalization(applyPunctuation(applyApostrophes(prefix, o.apostrophes), o.punctuation), o.capitalization).trim() || undefined;
}

function resolveLast(parsed: ParsedName): string | undefined {
  if (parsed.last == null) return undefined;
  const last = normalizeTrim(parsed.last);
  return last.length > 0 ? last : undefined;
}

function resolveSuffix(parsed: ParsedName, suffixMode: ResolvedOptions['suffix'], o: ResolvedOptions): string | undefined {
  const suffix = parsed.suffix ? normalizeCollapseSpaces(parsed.suffix) : undefined;
  if (suffixMode === 'omit') return undefined;

  if (parsed.suffixTokens && parsed.suffixTokens.length > 0) {
    return renderAffixTokens(parsed.suffixTokens, 'suffix', o) ?? suffix;
  }
  if (!suffix) return undefined;
  return applyCapitalization(applyPunctuation(applyApostrophes(suffix, o.apostrophes), o.punctuation), o.capitalization).trim() || undefined;
}

function applyPunctuation(value: string, mode: ResolvedOptions['punctuation']): string {
  if (mode === 'strip') return value.replace(/\./g, '');
  return value;
}

function applyApostrophes(value: string, mode: ResolvedOptions['apostrophes']): string {
  if (mode === 'ascii') return value.replace(/[\u2019\u2018\u02BC]/g, "'");
  return value;
}

function applyCapitalization(value: string, mode: ResolvedOptions['capitalization']): string {
  if (mode === 'lower') return value.toLowerCase();
  if (mode === 'upper') return value.toUpperCase();
  return value;
}

function renderAffixTokens(tokens: ParsedName['prefixTokens'], ctx: 'prefix', o: ResolvedOptions): string | undefined;
function renderAffixTokens(tokens: ParsedName['suffixTokens'], ctx: 'suffix', o: ResolvedOptions): string | undefined;
function renderAffixTokens(tokens: any, ctx: 'prefix' | 'suffix', o: ResolvedOptions): string | undefined {
  if (!tokens || tokens.length === 0) return undefined;

  const sp = getSpaceTokens();
  const form = ctx === 'prefix' ? o.prefixForm : o.suffixForm;
  const anyPreserve = o.capitalization === 'preserve' || o.punctuation === 'preserve' || o.apostrophes === 'preserve';

  const rendered = tokens.map((tok: any) => {
    let base = String(tok.value ?? '').trim();

    if (form === 'long' && tok.canonicalLong) {
      // Explicit long form always expands even if another dimension is 'preserve'
      base = tok.canonicalLong;
    } else if (form === 'short' && tok.canonicalShort && !anyPreserve) {
      base = tok.canonicalShort;
    }

    base = applyApostrophes(base, o.apostrophes);
    base = applyPunctuation(base, o.punctuation);
    base = applyCapitalization(base, o.capitalization);
    return base.trim();
  }).filter((s: string) => s.length > 0);

  if (rendered.length === 0) return undefined;
  if (ctx === 'suffix') {
    const commaSep = ',' + boundarySpace('commaSpace', o, sp);
    return rendered.join(commaSep);
  }
  const prefixSep = boundarySpace('prefixToNext', o, sp);
  return rendered.map((part: string) => part.replace(/ /g, prefixSep)).join(prefixSep);
}

type Boundary =
  | 'space'
  | 'prefixToNext'
  | 'givenToLast'
  | 'initialTight'
  | 'initialToWord'
  | 'commaSpace'
  | 'commaToGiven';

function boundarySpace(boundary: Boundary, o: ResolvedOptions, t: SpaceToken): string {
  const noBreak = o.noBreak;
  const typography = o.typography;

  if (noBreak === 'none' || typography === 'plain' && noBreak !== 'all') {
    return t.SP;
  }

  if (noBreak === 'all') {
    return t.NBSP;
  }

  // smart
  switch (boundary) {
    case 'initialTight':
      return typography === 'ui' || typography === 'fine' ? t.NNBSP : t.NBSP;
    case 'prefixToNext':
    case 'givenToLast':
    case 'initialToWord':
    case 'commaSpace':
    case 'commaToGiven':
      return t.NBSP;
    case 'space':
    default:
      return t.SP;
  }
}

function joinInitials(initials: string[], o: ResolvedOptions, t: SpaceToken): string {
  if (initials.length === 0) return '';
  if (initials.length === 1) return initials[0];

  const sep = boundarySpace('initialTight', o, t);
  return initials.join(sep);
}

function renderMiddle(parsed: ParsedName, middleMode: ResolvedOptions['middle'], o: ResolvedOptions, t: SpaceToken): string | undefined {
  if (!parsed.middle) return undefined;
  const middle = normalizeTrim(parsed.middle);
  if (!middle) return undefined;

  if (parsed.ambiguousMiddleOrFamily) return middle;

  if (middleMode === 'none') {
    return undefined;
  }
  if (middleMode === 'full') return middle;

  // initial
  const initials = toWords(middle).map(toInitial).filter(Boolean) as string[];
  if (initials.length === 0) return undefined;
  return joinInitials(initials, o, t);
}

function renderGivenPlusMiddle(
  parsed: ParsedName,
  o: ResolvedOptions,
  t: SpaceToken
): { givenLikeText?: string; finalGivenToken?: string } {
  const given = resolveGiven(parsed, o.prefer);
  if (!given) return { givenLikeText: undefined, finalGivenToken: undefined };

  if (o.preset === 'initialed') {
    const firstInitial = toInitial(given);
    const middleInitials = parsed.middle ? toWords(normalizeTrim(parsed.middle)).map(toInitial).filter(Boolean) as string[] : [];
    const all = [firstInitial, ...middleInitials].filter(Boolean) as string[];
    const initialsText = joinInitials(all, o, t);
    const finalToken = all[all.length - 1];
    return { givenLikeText: initialsText, finalGivenToken: finalToken };
  }

  let effectiveMiddleMode = o.middle;

  const usesFullGiven = o.prefer === 'fullGiven' && parsed.fullGiven && given === normalizeTrim(parsed.fullGiven);
  if (usesFullGiven) {
    effectiveMiddleMode = 'none';
  }

  // Special case for 'display' preset: If the first name is just an initial,
  // include the middle initial(s) to preserve distinctiveness (e.g. "W. A. Jones").
  if (o.preset === 'display' && effectiveMiddleMode === 'none') {
    if (/^[A-Za-z]\.?$/.test(given.trim())) {
      effectiveMiddleMode = 'initial';
    }
  }

  const middleText = usesFullGiven ? undefined : renderMiddle(parsed, effectiveMiddleMode, o, t);
  let givenLikeText = given;
  let finalGivenToken = given;

  if (middleText) {
    const sep = boundarySpace('space', o, t);
    givenLikeText = given + sep + middleText;
    finalGivenToken = middleText;
  }

  // Handle library preset appending fullGiven
  if (o.preset === 'library' && parsed.fullGiven) {
    const fullGivenTrimmed = normalizeTrim(parsed.fullGiven);
    if (fullGivenTrimmed) {
      givenLikeText += `${t.SP}(${fullGivenTrimmed})`;
      finalGivenToken = `(${fullGivenTrimmed})`;
    }
  }

  return { givenLikeText, finalGivenToken };
}

function applyParticleFiling(
  lastText: string | undefined,
  parsed: ParsedName,
  o: ResolvedOptions
): { filedLast?: string; trailingParticle?: string } {
  if (!lastText || o.particleFiling !== 'ignoreLeading') {
    return { filedLast: lastText };
  }

  const profile = getLocaleProfile(o.locale);

  if (parsed.familyParticle && parsed.familyParts && parsed.familyParts.length > 0) {
    const particleLower = parsed.familyParticle.toLowerCase();
    if (profile.retainedFilingParticles?.has(particleLower)) {
      return { filedLast: lastText };
    }
    return {
      filedLast: parsed.familyParts.join(' '),
      trailingParticle: parsed.familyParticle,
    };
  }

  const matched = matchLeadingFamilyParticle(lastText.split(/\s+/).filter(Boolean), o.locale);
  if (matched && matched.shouldIgnoreInFiling) {
    return {
      filedLast: matched.remainder.join(' '),
      trailingParticle: matched.particle,
    };
  }

  return { filedLast: lastText };
}

function renderSingle(parsed: ParsedName, o: ResolvedOptions): RenderedPersonParts {
  const t = getSpaceTokens();

  const prefixText = resolvePrefix(parsed, o.prefix, o);
  let lastText = resolveLast(parsed);
  const suffixText = resolveSuffix(parsed, o.suffix, o);

  let { givenLikeText } = renderGivenPlusMiddle(parsed, o, t);

  // Preset formalShort: prefix + last (fall back to given/nickname for mononyms)
  if (o.preset === 'formalShort') {
    const pieces: string[] = [];
    if (prefixText) pieces.push(prefixText);
    if (lastText) pieces.push(lastText);
    else {
      const fallbackGiven = resolveGiven(parsed, o.prefer);
      if (fallbackGiven) pieces.push(fallbackGiven);
    }

    let base = '';
    if (pieces.length === 0) base = '';
    else if (pieces.length === 1) base = pieces[0];
    else base = `${pieces[0]}${boundarySpace('prefixToNext', o, t)}${pieces[1]}`;

    if (suffixText) {
      base += `,${boundarySpace('commaSpace', o, t)}${suffixText}`;
    }

    return { prefixText, givenText: undefined, lastText, suffixText, fullText: base };
  }

  // Preset firstOnly / preferredFirst
  if (o.preset === 'firstOnly' || o.preset === 'preferredFirst') {
    const onlyGiven = resolveGiven(parsed, o.prefer);
    const normalizedOnlyGiven = onlyGiven ? normalizeTrim(onlyGiven) : undefined;
    const effectivePrefix = prefixText;
    if (!normalizedOnlyGiven) {
      return { prefixText: effectivePrefix, givenText: undefined, lastText, suffixText, fullText: '' };
    }

    if (effectivePrefix) {
      const sep = boundarySpace('prefixToNext', o, t);
      return { prefixText: effectivePrefix, givenText: normalizedOnlyGiven, lastText, suffixText, fullText: effectivePrefix + sep + normalizedOnlyGiven };
    }
    return { prefixText: undefined, givenText: normalizedOnlyGiven, lastText, suffixText, fullText: normalizedOnlyGiven };
  }

  // Build based on order
  if (o.order === 'family-given') {
    const filed = applyParticleFiling(lastText, parsed, o);
    lastText = filed.filedLast;
    if (filed.trailingParticle) {
      givenLikeText = givenLikeText
        ? `${givenLikeText}${boundarySpace('space', o, t)}${filed.trailingParticle}`
        : filed.trailingParticle;
    }

    const pieces: string[] = [];
    if (lastText) pieces.push(lastText);

    if (givenLikeText) {
      if (lastText) {
        const comma = ',';
        const afterComma = boundarySpace('commaToGiven', o, t);
        pieces.push(comma + afterComma + givenLikeText);
      } else {
        pieces.push(givenLikeText);
      }
    }

    let base = pieces.join('');

    if (suffixText) {
      const comma = ',';
      const afterComma = boundarySpace('commaSpace', o, t);
      base += comma + afterComma + suffixText;
    }

    return {
      prefixText: undefined,
      givenText: givenLikeText,
      lastText,
      suffixText,
      fullText: base,
    };
  }

  // Default: given-family (or auto)
  let base = '';
  const emitted: string[] = [];
  if (prefixText) emitted.push(prefixText);
  if (givenLikeText) emitted.push(givenLikeText);
  if (lastText) emitted.push(lastText);

  if (emitted.length === 0) {
    base = '';
  } else if (emitted.length === 1) {
    base = emitted[0];
  } else {
    if (prefixText && givenLikeText) {
      base = prefixText + boundarySpace('prefixToNext', o, t) + givenLikeText;
      if (lastText) {
        base += boundarySpace('givenToLast', o, t) + lastText;
      }
    } else if (givenLikeText && lastText) {
      base = givenLikeText + boundarySpace('givenToLast', o, t) + lastText;
    } else if (prefixText && lastText) {
      base = prefixText + boundarySpace('prefixToNext', o, t) + lastText;
    } else {
      base = emitted.join(boundarySpace('space', o, t));
    }
  }

  if (suffixText) {
    const comma = ',';
    const afterComma = boundarySpace('commaSpace', o, t);
    base += comma + afterComma + suffixText;
  }

  return { prefixText, givenText: givenLikeText, lastText, suffixText, fullText: base };
}

function normalizeCompareKey(value?: string): string | undefined {
  if (!value) return undefined;
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function joinList(items: string[], o: ResolvedOptions): string {
  const n = items.length;
  if (n === 0) return '';
  if (n === 1) return items[0];
  if (n === 2) return `${items[0]} ${o.conjunction} ${items[1]}`;

  const head = items.slice(0, -1).join(', ');
  const tail = items[n - 1];
  const comma = o.oxfordComma ? ',' : '';
  return `${head}${comma} ${o.conjunction} ${tail}`;
}

function shouldShare(mode: ResolvedOptions['shareLastName' | 'sharePrefix' | 'shareSuffix'], same: boolean): boolean {
  if (mode === 'never') return false;
  if (mode === 'whenSame') return same;
  return same;
}

function joinCouple(a: RenderedPersonParts, b: RenderedPersonParts, o: ResolvedOptions): string {
  const t = getSpaceTokens();
  const aLastKey = normalizeCompareKey(a.lastText);
  const bLastKey = normalizeCompareKey(b.lastText);
  const aPrefixKey = normalizeCompareKey(a.prefixText);
  const bPrefixKey = normalizeCompareKey(b.prefixText);
  const aSuffixKey = normalizeCompareKey(a.suffixText);
  const bSuffixKey = normalizeCompareKey(b.suffixText);
  const sameLast = aLastKey != null && aLastKey === bLastKey;
  const samePrefix = aPrefixKey != null && aPrefixKey === bPrefixKey;
  const sameSuffix = aSuffixKey != null && aSuffixKey === bSuffixKey;

  // Apply couple compression for given-family and auto orders (not family-given or firstOnly/preferredFirst).
  if (o.order === 'family-given' || o.preset === 'firstOnly' || o.preset === 'preferredFirst') {
    return `${a.fullText} ${o.conjunction} ${b.fullText}`;
  }

  const shareLast = shouldShare(o.shareLastName, sameLast);
  const sharePrefix = shouldShare(o.sharePrefix, samePrefix);
  const shareSuffix = shouldShare(o.shareSuffix, sameSuffix);
  if ((a.suffixText || b.suffixText) && !shareSuffix) {
    return `${a.fullText} ${o.conjunction} ${b.fullText}`;
  }

  // Pattern A — shared last, prefixes omitted
  if (shareLast && !a.prefixText && !b.prefixText && a.givenText && b.givenText && a.lastText) {
    const glue = boundarySpace('givenToLast', o, t);
    let result = `${a.givenText} ${o.conjunction} ${b.givenText}${glue}${a.lastText}`;
    if (shareSuffix && a.suffixText) {
      result += `,${boundarySpace('commaSpace', o, t)}${a.suffixText}`;
    }
    return result;
  }

  // Pattern B — shared last, prefixes included
  if (shareLast && a.lastText && a.givenText && b.givenText && a.prefixText && b.prefixText) {
    if (sharePrefix && samePrefix) {
      const prefixGlue = boundarySpace('prefixToNext', o, t);
      const lastGlue = boundarySpace('givenToLast', o, t);
      let result = `${a.prefixText}${prefixGlue}${a.givenText} ${o.conjunction} ${b.givenText}${lastGlue}${a.lastText}`;
      if (shareSuffix && a.suffixText) {
        result += `,${boundarySpace('commaSpace', o, t)}${a.suffixText}`;
      }
      return result;
    }

    const lastGlue = boundarySpace('givenToLast', o, t);
    const prefix2Glue = boundarySpace('prefixToNext', o, t);
    let result = `${a.prefixText} ${o.conjunction} ${b.prefixText}${prefix2Glue}${a.givenText} ${o.conjunction} ${b.givenText}${lastGlue}${a.lastText}`;
    if (shareSuffix && a.suffixText) {
      result += `,${boundarySpace('commaSpace', o, t)}${a.suffixText}`;
    }
    return result;
  }

  // Pattern C — fallback to full names
  return `${a.fullText} ${o.conjunction} ${b.fullText}`;
}

// =============================================================================
// ENTITY TYPE DETECTION AND FORMATTING
// =============================================================================

function isParsedNameEntity(input: unknown): input is ParsedNameEntity {
  return (
    typeof input === 'object' &&
    input !== null &&
    'kind' in input &&
    typeof (input as ParsedNameEntity).kind === 'string'
  );
}

function personEntityToLegacy(entity: PersonNameEntity): ParsedName {
  return entityToLegacy(entity) || {};
}

/**
 * Format an organization name based on preset
 */
function formatOrganization(org: OrganizationName, o: ResolvedOptions): string {
  const t = getSpaceTokens();
  // Use normalized display name so stray whitespace or embedded angle-bracket emails don't leak
  const fullName = org.meta.normalized.trim() || org.meta.raw.trim();
  const baseName = org.baseName;
  const legalSuffix = org.legalSuffixRaw;

  switch (o.preset) {
    case 'informal':
    case 'firstOnly':
    case 'preferredFirst':
    case 'formalShort':
    case 'initialed':
      return baseName;

    case 'alphabetical':
    case 'indexName':
    case 'library':
      if (legalSuffix) {
        const trimmed = legalSuffix.replace(/^[,\s]+/, '');
        return `${baseName},${boundarySpace('commaSpace', o, t)}${trimmed}`;
      }
      return baseName;

    case 'display':
    case 'preferredDisplay':
    case 'formalFull':
    default:
      return fullName;
  }
}

/**
 * Format a family/household name based on preset (English, French, Spanish)
 */
function formatFamily(family: FamilyName, o: ResolvedOptions): string {
  const t = getSpaceTokens();
  const familyName = family.familyName;
  const article = family.article;
  const familyWord = family.familyWord;
  const style = family.style;
  const isLeadingWord = familyWord === 'Famille' || familyWord === 'Familia';

  switch (o.preset) {
    case 'informal':
    case 'firstOnly':
    case 'preferredFirst':
      if (style === 'pluralSurname') {
        const art = article || 'The';
        return `${art}${boundarySpace('prefixToNext', o, t)}${familyName}`;
      }
      return familyName;

    case 'formalShort':
      if (style === 'pluralSurname') {
        const art = article || 'The';
        return `${art}${boundarySpace('prefixToNext', o, t)}${familyName}`;
      }
      if (isLeadingWord) {
        return `${familyWord}${boundarySpace('prefixToNext', o, t)}${familyName}`;
      }
      return `${familyName}${boundarySpace('givenToLast', o, t)}${familyWord || 'Family'}`;

    case 'alphabetical':
    case 'indexName':
    case 'library':
      if (familyWord && !isLeadingWord) {
        return `${familyName}${boundarySpace('givenToLast', o, t)}${familyWord}`;
      }
      return familyName;

    case 'initialed':
      return familyName;

    case 'display':
    case 'preferredDisplay':
    case 'formalFull':
    default:
      if (isLeadingWord) {
        if (article) {
          return `${article}${boundarySpace('prefixToNext', o, t)}${familyWord}${boundarySpace('givenToLast', o, t)}${familyName}`;
        }
        return `${familyWord}${boundarySpace('prefixToNext', o, t)}${familyName}`;
      }
      if (article && familyWord) {
        return `${article}${boundarySpace('prefixToNext', o, t)}${familyName}${boundarySpace('givenToLast', o, t)}${familyWord}`;
      }
      if (article) {
        return `${article}${boundarySpace('prefixToNext', o, t)}${familyName}`;
      }
      if (familyWord) {
        return `${familyName}${boundarySpace('givenToLast', o, t)}${familyWord}`;
      }
      return familyName;
  }
}

/**
 * Format a compound name (multiple people) based on preset
 */
function formatCompound(compound: CompoundName, o: ResolvedOptions): string {
  const t = getSpaceTokens();
  const compoundConnector =
    compound.connector === '&' ? '&' :
    compound.connector === '+' ? '+' :
    compound.connector === 'et' ? 'et' :
    compound.connector === 'y' ? 'y' :
    compound.connector === 'e' ? 'e' : 'and';
  const connector = o.explicitConjunction ? o.conjunction : compoundConnector;

  const firstOnly = o.preset === 'firstOnly' || o.preset === 'preferredFirst';
  const familyKey = normalizeCompareKey(compound.sharedFamily);
  const canShare = !firstOnly && o.shareLastName !== 'never' && familyKey &&
    compound.members.every(member => member.kind === 'person' &&
      normalizeCompareKey(member.family) === familyKey && !resolveSuffix(personEntityToLegacy(member), o.suffix, o));
  const sharedFamily = canShare ? compound.sharedFamily : undefined;

  // In formalShort with a shared family, check whether prefixes are uniform/complete:
  // - All members have honorifics ("Mr. & Mrs. John Smith") -> "Mr. & Mrs. Smith"
  // - No members have honorifics ("John & Jane Smith") -> "Smith"
  // - Mixed honorifics ("Dr. Bob & Mary Smith") -> keep both members ("Dr. Bob & Mary Smith") instead of dropping Mary!
  const formalShortMixedPrefixes =
    o.preset === 'formalShort' &&
    Boolean(sharedFamily) &&
    compound.members.some(m => m.kind === 'person' && Boolean(resolvePrefix(personEntityToLegacy(m), o.prefix, o))) &&
    compound.members.some(m => m.kind === 'person' && !resolvePrefix(personEntityToLegacy(m), o.prefix, o));

  const formattedMembers = compound.members.map(member => {
    if (member.kind === 'person') {
      const parsed = personEntityToLegacy(member);
      if (sharedFamily) {
        if (o.preset === 'formalShort') {
          if (formalShortMixedPrefixes) {
            const p = resolvePrefix(parsed, o.prefix, o);
            const g = resolveGiven(parsed, o.prefer);
            if (p && g) return `${p}${boundarySpace('prefixToNext', o, t)}${g}`;
            return p || g || '';
          }
          return resolvePrefix(parsed, o.prefix, o) || '';
        }
        // Clear all family fields so particle filing cannot reintroduce them per member.
        return renderSingle({ ...parsed, last: undefined, familyParts: undefined, familyParticle: undefined }, o).fullText;
      }
      return renderSingle(parsed, o).fullText;
    }
    return member.text;
  }).filter(Boolean);

  const joined = formattedMembers.join(` ${connector} `);
  if (sharedFamily) {
    if (!joined) return sharedFamily;
    if (o.order === 'family-given' && o.preset !== 'formalShort') {
      if (o.particleFiling === 'ignoreLeading') {
        const matched = matchLeadingFamilyParticle(sharedFamily.split(/\s+/).filter(Boolean), o.locale);
        if (matched && matched.shouldIgnoreInFiling) {
          return `${matched.remainder.join(' ')},${boundarySpace('commaSpace', o, t)}${joined}${boundarySpace('space', o, t)}${matched.particle}`;
        }
      }
      return `${sharedFamily},${boundarySpace('commaSpace', o, t)}${joined}`;
    }
    return `${joined}${boundarySpace('givenToLast', o, t)}${sharedFamily}`;
  }
  return joined;
}

function formatUnknown(unknown: UnknownName): string {
  return unknown.text || unknown.meta.raw || '';
}

function formatRejected(rejected: RejectedName): string {
  return rejected.meta.raw || '';
}

function formatEntity(entity: ParsedNameEntity, o: ResolvedOptions): string {
  switch (entity.kind) {
    case 'person':
      return renderSingle(personEntityToLegacy(entity as PersonNameEntity), o).fullText;
    case 'organization':
      return formatOrganization(entity as OrganizationName, o);
    case 'family':
    case 'household':
      return formatFamily(entity as FamilyName, o);
    case 'compound':
      return formatCompound(entity as CompoundName, o);
    case 'unknown':
      return formatUnknown(entity as UnknownName);
    case 'rejected':
      return formatRejected(entity as RejectedName);
    default:
      return (entity as any).meta?.raw || '';
  }
}

function ensureParsedLegacy(input: FormatInput, locale: string): ParsedName {
  if (typeof input === 'string') {
    return parsePersonName(input, { locale });
  }
  if (isParsedNameEntity(input)) {
    if (input.kind === 'person') {
      return personEntityToLegacy(input as PersonNameEntity);
    }
    return parsePersonName(input.meta.raw, { locale });
  }
  return input as ParsedName;
}

/**
 * Public formatting entry point (single name or array of names).
 */
function formatNameText(
  input: FormatInput | Array<FormatInput>,
  options?: NameFormatOptions
): string {
  // Infer fallback locale from an entity if caller didn't explicitly pass options.locale
  const inferredLocale = !Array.isArray(input) && isParsedNameEntity(input) ? input.meta.locale : undefined;
  const o = resolveOptions(options, inferredLocale);

  if (Array.isArray(input)) {
    if (o.join === 'none') {
      throw new Error('formatName: array input requires options.join !== "none"');
    }

    const formatItem = (item: FormatInput): string => {
      if (isParsedNameEntity(item)) {
        return formatEntity(item, o);
      }
      if (typeof item === 'string') {
        if (!item.trim()) return '';
        const entity = parseName(item, { locale: o.locale });
        if (entity.kind !== 'person' && entity.kind !== 'unknown') {
          return formatEntity(entity, o);
        }
        if (entity.kind === 'unknown') {
          return formatUnknown(entity);
        }
        const legacy = personEntityToLegacy(entity);
        legacy.ambiguousMiddleOrFamily = undefined;
        return renderSingle(legacy, o).fullText;
      }
      return renderSingle(item, o).fullText;
    };

    if (o.join === 'list' || input.length !== 2) {
      const rendered = input.map(formatItem).filter(Boolean);
      return joinList(rendered, o);
    }

    // Parse each item once for couple check
    const resolved = input.map(item => {
      if (typeof item === 'string') {
        if (!item.trim()) return { kind: 'empty' as const };
        const entity = parseName(item, { locale: o.locale });
        return { kind: 'entity' as const, entity, fromString: true };
      }
      if (isParsedNameEntity(item)) {
        return { kind: 'entity' as const, entity: item, fromString: false };
      }
      return { kind: 'legacy' as const, legacy: item };
    });

    if (resolved.some(r => r.kind === 'empty' || (r.kind === 'entity' && r.entity.kind !== 'person'))) {
      const rendered = resolved.map(r => {
        if (r.kind === 'empty') return '';
        if (r.kind === 'legacy') return renderSingle(r.legacy, o).fullText;
        if (r.fromString && r.entity.kind === 'person') {
          const legacy = personEntityToLegacy(r.entity);
          legacy.ambiguousMiddleOrFamily = undefined;
          return renderSingle(legacy, o).fullText;
        }
        return formatEntity(r.entity, o);
      }).filter(Boolean);
      return joinList(rendered, o);
    }

    const [p1, p2] = resolved.map(r => {
      if (r.kind === 'legacy') return r.legacy;
      if (r.kind === 'entity' && r.entity.kind === 'person') {
        const legacy = personEntityToLegacy(r.entity);
        if (r.fromString) legacy.ambiguousMiddleOrFamily = undefined;
        return legacy;
      }
      return ensureParsedLegacy('', o.locale);
    });
    const r1 = renderSingle(p1, { ...o, join: 'none' });
    const r2 = renderSingle(p2, { ...o, join: 'none' });
    return joinCouple(r1, r2, o);
  }

  // Single input - check if it's a ParsedNameEntity
  if (isParsedNameEntity(input)) {
    return formatEntity(input, o);
  }

  // String input: handle empty string cleanly without throwing, then classify once
  if (typeof input === 'string') {
    if (!input.trim()) return '';
    const entity = parseName(input, { locale: o.locale });
    if (entity.kind !== 'person') {
      return formatEntity(entity, o);
    }
    const legacy = personEntityToLegacy(entity);
    // String inputs retain the legacy compact-display policy for ambiguous middle names
    legacy.ambiguousMiddleOrFamily = undefined;
    return renderSingle(legacy, o).fullText;
  }

  // Legacy ParsedName object
  return renderSingle(input, o).fullText;
}

/** Render text first, then escape every emitted value exactly once for HTML. */
export function formatName(
  input: FormatInput | Array<FormatInput>,
  options?: NameFormatOptions
): string {
  let result = formatNameText(input, options);
  if (options?.noBreak === 'all') result = result.replace(/ /g, '\u00A0');
  if (options?.output !== 'html') return result;
  return escapeForHtml(result).replace(/\u00A0/g, '&nbsp;').replace(/\u202F/g, '&#8239;');
}
