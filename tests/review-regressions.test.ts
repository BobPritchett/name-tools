import { describe, expect, it } from 'vitest';
import {
  entityToLegacy, extractPronouns, fillPronounTemplate, formatName, getFirstName,
  getLastName, getNickname, getPronounSet, hasPronouns, parseName, parseNameList,
  parsePersonName,
} from '../src';
import type { NameFormatOptions, ParsedName, PersonName } from '../src';

function person(input: string): PersonName {
  const parsed = parseName(input);
  expect(parsed.kind).toBe('person');
  if (parsed.kind !== 'person') throw new Error(`Expected person: ${input}`);
  return parsed;
}

describe('review: HTML rendering boundary', () => {
  const markup = '<img src=x onerror=alert`1`>';
  const escaped = '&lt;img src=x onerror=alert`1`&gt;';

  it('escapes markup in a suffix parsed from a string', () => {
    expect(formatName(`John Smith, PhD ${markup}`, { output: 'html' }))
      .toBe(`John Smith, Ph.D., ${escaped}`);
  });

  it.each(['prefix', 'suffix'] as const)('escapes %s token values and canonical forms', field => {
    for (const form of ['asInput', 'short', 'long'] as const) {
      const name: ParsedName = {
        first: 'John', last: 'Smith',
        [`${field}Tokens`]: [{ type: 'other', value: markup, canonicalShort: markup, canonicalLong: markup }],
      };
      const before = JSON.stringify(name);
      const options: NameFormatOptions = { output: 'html', preset: 'formalFull', [`${field}Form`]: form };
      const result = formatName(name, options);
      expect(result).toContain(escaped);
      expect(result).not.toContain('<img');
      expect(JSON.stringify(name)).toBe(before);
    }
  });

  it('escapes particle filing fields', () => {
    expect(formatName({ first: 'John', last: 'van Smith', familyParticle: markup, familyParts: [markup] }, {
      output: 'html', preset: 'indexName', particleFiling: 'ignoreLeading',
    })).toBe(`${escaped}, John ${escaped}`);
  });

  it('escapes final output exactly once, including conjunctions and typography', () => {
    expect(formatName([{ first: 'A&B', last: 'Smith' }, { first: 'Jane', last: 'Smith' }], {
      output: 'html', join: 'couple', conjunction: '<and>', typography: 'ui', noBreak: 'smart',
    })).toBe('A&amp;B &lt;and&gt; Jane&nbsp;Smith');
    expect(formatName({ first: 'Émile', last: "O'Connor" }, { output: 'html', preset: 'initialed' }))
      .toBe('É. O&#39;Connor');
  });
});

describe('review: recipient boundaries', () => {
  it.each([', ', '; ', '\n', '\r\n'])('preserves apostrophized recipients separated by %j', separator => {
    const result = parseNameList(`Sean O'Connor <sean@example.com>${separator}Jane Doe <jane@example.com>`);
    expect(result.map(r => r.email)).toEqual(['sean@example.com', 'jane@example.com']);
    expect(result.map(r => r.display?.kind === 'person' && r.display.family)).toEqual(["O'Connor", 'Doe']);
  });

  it('does not open a quote inside an apostrophized surname without email', () => {
    expect(parseNameList("Sean O'Connor; Jane Doe").map(r => r.raw)).toEqual(["Sean O'Connor", 'Jane Doe']);
  });

  it.each(['Alice <alice@example.com>', 'alice@example.com', 'alice@example.com (Alice)'])
  ('splits a completed mailbox from a name-only recipient: %s', mailbox => {
    const result = parseNameList(`${mailbox}, Bob`);
    expect(result).toHaveLength(2);
    expect(result[0].email).toBe('alice@example.com');
    expect(result[1].display).toMatchObject({ kind: 'person', given: 'Bob' });
  });

  it('protects a parenthetical reversed display name', () => {
    const result = parseNameList('john@example.com (Doe, John); jane@example.com');
    expect(result).toHaveLength(2);
    expect(result.map(r => r.email)).toEqual(['john@example.com', 'jane@example.com']);
    expect(result[0].display).toMatchObject({ kind: 'person', given: 'John', family: 'Doe' });
  });

  it('respects quoted display names containing escaped quotes or apostrophes', () => {
    const result = parseNameList('"O\'Connor, Sean \\"Ace\\"" <sean@example.com>; Jane <jane@example.com>');
    expect(result.map(r => r.email)).toEqual(['sean@example.com', 'jane@example.com']);
    expect(parseNameList("'O'Connor, Sean' <sean@example.com>; Jane")).toHaveLength(2);
  });
});

describe('review: person parsing', () => {
  it('preserves apostrophes within both names', () => {
    expect(person("D'Arcy O'Connor")).toMatchObject({ given: "D'Arcy", family: "O'Connor" });
    expect(getNickname("D'Arcy O'Connor")).toBeUndefined();
    expect(formatName("D'Arcy O'Connor")).toBe("D'Arcy O'Connor");
  });

  it.each(['"Milo"', "'Milo'", '“Milo”', '‘Milo’'])('extracts matching nickname delimiters %s', nickname => {
    const input = `Émile ${nickname} Durand`;
    expect(person(input).nickname).toBe('Milo');
    expect(getNickname(input)).toBe('Milo');
    expect(formatName(input, { preset: 'preferredDisplay' })).toBe('Milo Durand');
  });

  it('does not extract mismatched nickname delimiters', () => {
    expect(person('John "Jack\' Smith').nickname).toBeUndefined();
    expect(getNickname('John "Jack\' Smith')).toBeUndefined();
  });

  it.each(['PhD, MBA', 'M.D., Ph.D.', 'Jr., PhD, MBA'])('preserves forward credential tails: %s', suffix => {
    const input = `John Smith, ${suffix}`;
    expect(person(input)).toMatchObject({ given: 'John', family: 'Smith', suffix, reversed: false });
    expect(parsePersonName(input)).toMatchObject({ first: 'John', last: 'Smith', suffix });
    expect(getFirstName(input)).toBe('John');
    expect(getLastName(input)).toBe('Smith');
  });

  it.each(['van Gogh', 'de la Cruz', 'von Beethoven'])('parses lowercase reversed particles: %s', family => {
    const input = `${family}, Vincent, Jr.`;
    expect(person(input)).toMatchObject({ given: 'Vincent', family, suffix: 'Jr.', reversed: true });
    expect(formatName(input)).toBe(`Vincent ${family}, Jr.`);
  });

  it.each(['Shonda Lynn Smith', 'Rhonda Lynn Smith'])('does not consume name substrings as titles: %s', input => {
    expect(parsePersonName(input).prefix).toBeUndefined();
    expect(formatName(input)).toBe(`${input.split(' ')[0]} Smith`);
  });

  it.each(['Jane Ma', 'David Duke'])('preserves a surname that resembles an affix: %s', input => {
    const [given, family] = input.split(' ');
    expect(person(input)).toMatchObject({ given, family });
    expect(parsePersonName(input)).toMatchObject({ first: given, last: family });
    expect(parsePersonName(input).suffix).toBeUndefined();
    expect(formatName(input)).toBe(input);
  });

  it('still recognizes explicit and abbreviated qualifications', () => {
    for (const input of ['Jane Smith, MA', 'Jane Smith M.A.', 'Jane Smith MA']) {
      expect(parsePersonName(input).last).toBe('Smith');
      expect(formatName(input)).toBe('Jane Smith, M.A.');
    }
    expect(formatName('Jane Smith Esq')).toBe('Jane Smith, Esq.');
  });

  it('keeps attached honorifics and title-only input behavior', () => {
    expect(person('Dr.Jane Doe')).toMatchObject({ honorific: 'Dr.', given: 'Jane', family: 'Doe' });
    expect(parsePersonName('Dr.Jane Doe')).toMatchObject({ prefix: 'Dr.', first: 'Jane', last: 'Doe' });
    expect(parseName('Dr.').kind).toBe('unknown');
  });

  it.each(['Dr. Shirley Temple', 'Dr. John Church'])('allows a person with an institution-like surname: %s', input => {
    expect(parseName(input, { strictKind: 'person' }).kind).toBe('person');
  });

  it.each(['Dr. John Church Foundation', 'Dr. John Church, Inc.', 'Temple University', 'Church of England'])
  ('retains stronger organization evidence: %s', input => {
    expect(parseName(input).kind).toBe('organization');
  });

  it.each(['Mr. John Smith <john@example.com>', 'Dr. Jane Doe <jane@example.com>', 'Shonda Lynn Smith'])
  ('keeps non-lossy formats consistent across inputs: %s', input => {
    const entity = person(input);
    const legacy = parsePersonName(input);
    expect([legacy.first, legacy.middle, legacy.last]).toEqual([entity.given, entity.middle, entity.family]);
    for (const preset of ['formalFull', 'firstOnly', 'indexName'] as const) {
      expect(formatName(input, { preset })).toBe(formatName(entity, { preset }));
      expect(formatName(legacy, { preset })).toBe(formatName(entityToLegacy(entity)!, { preset }));
    }
  });

  it('does not warn about nonexistent interior tokens', () => {
    const entity = person('John Smith');
    expect(entity.meta.warningCodes ?? []).toEqual([]);
    expect(entity.alternatives).toBeUndefined();
    const calls: string[] = [];
    parseName('John Smith', { givenNameEvidence: token => { calls.push(token); return { found: false }; } });
    expect(calls).toEqual([]);
    expect(person('John Robert Smith').meta.warningCodes).toContain('AMBIGUOUS_MIDDLE_OR_FAMILY');
  });

  it.each(['', '   ', '\t\n'])('preserves raw blank input and applies strict mode: %j', input => {
    expect(parseName(input)).toMatchObject({ kind: 'unknown', meta: { raw: input, normalized: '' } });
    expect(parseName(input, { strictKind: 'person' }))
      .toMatchObject({ kind: 'rejected', rejectedAs: 'unknown', meta: { raw: input } });
  });
});

describe('review: compound names and couple rendering', () => {
  it.each([
    ['Bob & Mary Ann Smith', 'Smith', 'Ann'],
    ['Bob & Mary van der Berg', 'van der Berg', undefined],
  ] as const)('preserves full compound members: %s', (input, family, middle) => {
    const result = parseName(input);
    expect(result).toMatchObject({ kind: 'compound', sharedFamily: family });
    if (result.kind !== 'compound') throw new Error('Expected compound');
    expect(result.members[0]).toMatchObject({ given: 'Bob', family });
    expect(result.members[1]).toMatchObject({ given: 'Mary', family });
    expect((result.members[1] as PersonName).middle).toBe(middle);
    expect(formatName(result, { preset: 'formalFull' })).toBe(input);
  });

  it.each(['Drs. John Smith and Jane Doe', 'Mr. & Mrs. John Smith and Jane Doe'])
  ('preserves differing surnames with shared honorifics: %s', input => {
    const result = parseName(input);
    expect(result.kind).toBe('compound');
    if (result.kind !== 'compound') throw new Error('Expected compound');
    expect(result.sharedFamily).toBeUndefined();
    expect(result.members).toMatchObject([{ given: 'John', family: 'Smith' }, { given: 'Jane', family: 'Doe' }]);
    expect(formatName(result)).toBe('John Smith and Jane Doe');
  });

  it('parses reversed compound members, not just their shared surname', () => {
    const result = parseName('Smith, Bill & Mary');
    expect(result).toMatchObject({ kind: 'compound', sharedFamily: 'Smith', members: [
      { given: 'Bill', family: 'Smith' }, { given: 'Mary', family: 'Smith' },
    ] });
    expect(formatName(result)).toBe('Bill & Mary Smith');
    expect(formatName(result, { preset: 'alphabetical' })).toBe('Smith, Bill & Mary');
  });

  it.each([
    [['John Smith Jr.', 'Jane Smith Sr.'], 'John Smith, Jr. and Jane Smith, Sr.'],
    [['John Smith Jr.', 'Jane Smith'], 'John Smith, Jr. and Jane Smith'],
  ])('preserves individual couple suffixes: %j', (names, expected) => {
    expect(formatName(names, { join: 'couple' })).toBe(expected);
    expect(formatName((names as string[]).map(parsePersonName), { join: 'couple', preset: 'formalFull' })).toBe(expected);
  });

  it('honors explicit suffix sharing choices', () => {
    const names = ['John Smith Jr.', 'Jane Smith Jr.'];
    expect(formatName(names, { join: 'couple', shareSuffix: 'never' })).toBe('John Smith, Jr. and Jane Smith, Jr.');
    expect(formatName(names, { join: 'couple', shareSuffix: 'whenSame' })).toBe('John and Jane Smith, Jr.');
  });

  it.each(['firstOnly', 'preferredFirst'] as const)('honors %s for compound strings and arrays', preset => {
    expect(formatName('John & Jane Smith', { preset })).toBe('John & Jane');
    expect(formatName(['John Smith', 'Jane Smith'], { join: 'couple', preset })).toBe('John and Jane');
    expect(formatName([person('John Smith'), person('Jane Smith')], { join: 'couple', preset })).toBe('John and Jane');
  });

  it('honors formalShort without falling back to the original full name', () => {
    expect(formatName('John & Jane Smith', { preset: 'formalShort' })).toBe('Smith');
    expect(formatName('Mr. & Mrs. John Smith', { preset: 'formalShort' })).toBe('Mr. & Mrs. Smith');
    expect(formatName('John & Jane Smith', { shareLastName: 'never' })).toBe('John Smith & Jane Smith');
  });

  it('preserves suffix ownership and full names in compound strings', () => {
    expect(formatName('John & Jane Smith, PhD', { preset: 'formalFull' }))
      .toBe('John Smith & Jane Smith, Ph.D.');
    expect(formatName('Bob & Mary Ann Smith', { shareLastName: 'never', preset: 'formalFull' }))
      .toBe('Bob Smith & Mary Ann Smith');
  });

  it('keeps organization formatting when a couple array contains a non-person', () => {
    expect(formatName(['Acme Inc.', 'Jane Smith'], { join: 'couple' })).toBe('Acme Inc. and Jane Smith');
  });

  it('does not discard an inconsistent member surname supplied by a caller', () => {
    const compound = parseName('John & Jane Doe');
    if (compound.kind !== 'compound' || compound.members[0].kind !== 'person') throw new Error('Expected compound');
    compound.members[0].family = 'Smith';
    expect(formatName(compound)).toBe('John Smith & Jane Doe');
  });
});

describe('review: pronoun normalization and typography', () => {
  it.each(['she / her / hers', ' she /her/ hers ', 'SHE / HER / HERS'])('normalizes %s before alias lookup', spec => {
    expect(getPronounSet(spec)).toEqual(getPronounSet('she/her/hers'));
    expect(fillPronounTemplate('{{possDet}} book', getPronounSet(spec))).toBe('her book');
  });

  it('extracts pronouns with spaces around the slash', () => {
    expect(hasPronouns('Alex (they / them)')).toBe(true);
    expect(extractPronouns('Alex (they / them)')).toMatchObject({ name: 'Alex', pronouns: { id: 'they' }, rawPronounSpec: 'they / them' });
  });

  it.each(['constructor', '__proto__'])('does not confuse inherited properties with built-in pronouns: %s', spec => {
    const result = getPronounSet(spec);
    expect(result).toMatchObject({ id: spec, subject: spec, object: spec });
    expect(typeof result.possessiveDeterminer).toBe('string');
    expect(typeof result.possessivePronoun).toBe('string');
    expect(typeof result.reflexive).toBe('string');
  });

  it.each(['plain', 'ui', 'fine'] as const)('honors noBreak:all with %s typography', typography => {
    expect(formatName('John van der Berg', { noBreak: 'all', typography })).toBe('John\u00a0van\u00a0der\u00a0Berg');
    expect(formatName(['John Smith', 'Jane Doe'], { join: 'list', noBreak: 'all', typography, output: 'html' }))
      .toBe('John&nbsp;Smith&nbsp;and&nbsp;Jane&nbsp;Doe');
  });
});
