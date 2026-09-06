import { describe, expect, it } from 'vitest';
import {
  parseName, parsePersonName, parseNameList, formatName, getPronounSet,
  extractPronouns, getPronouns, getPronounsForEntity, fillPronounTemplate,
  pronounsToGenderHint, isParticle,
} from '../src';
import { extractEmail } from '../src/email-extractor';

const plain = { typography: 'plain' as const, noBreak: 'none' as const };

describe('complete mailbox preservation', () => {
  const addresses = [
    "o'connor@example.com", "'lead@example.com", 'a+b@example.com',
    'a/b@example.com', 'a=tag@example.com', 'a!#$%&*+-^_{}|~b@example.com',
    'josé@exämple.com', '用户@例子.公司', 'a@xn--bcher-kva.example',
    '"last, first"@example.com', '"a;b"@example.com', '"a\\\"b"@example.com',
  ];
  it.each(addresses)('preserves the whole address %s across recipient formats', address => {
    for (const input of [address, `Jane <${address}>`, `${address} (Doe, Jane)`]) {
      expect(extractEmail(input)?.email, input).toBe(address);
      expect(parseNameList(input).map(r => r.email), input).toEqual([address]);
    }
  });

  it.each([
    'Jane <jane@example.com extra>', 'jane@example.com extra (Jane)',
    'a..b@example.com', '.jane@example.com', 'jane@-example.com',
    'jane@example..com', 'Jane <SMTP:bad-address>',
    'Jane <one@example.com two@example.com>', 'one@example.com two@example.com',
    'one@example.com Jane <two@example.com>',
    'Jane [mailto:jane%ZZ@example.com]', 'Jane [mailto:a@example.com,b@example.com]',
  ])('reports invalid or multiple addresses without extracting a fragment: %s', input => {
    expect(extractEmail(input)).toBeNull();
    const recipients = parseNameList(input);
    expect(recipients).toHaveLength(1);
    expect(recipients[0].email).toBeUndefined();
    expect(recipients[0].raw).toBe(input);
    expect(recipients[0].meta.warningCodes).toContain('INVALID_EMAIL');
  });

  it.each([
    'Jane [mailto:jane%2Btag@example.com?subject=Hello&cc=other@example.com]',
    'Jane <mailto:jane%2Btag@example.com?subject=Hello>',
    'mailto:jane%2Btag@example.com?subject=Hello',
  ])('separates URI parameters and decodes the address: %s', input => {
    expect(extractEmail(input)?.email).toBe('jane+tag@example.com');
    expect(parseNameList(input).map(r => r.email)).toEqual(['jane+tag@example.com']);
  });

  const quotePairs = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];
  it.each(quotePairs)('preserves every recipient with %s %s display quotes', (open, close) => {
    for (const separator of [', ', '; ', '\n']) {
      const expected = ["o'connor@example.com", 'bob@example.com', 'jane@example.com'];
      const parts = expected.map((email, i) => `${open}Doe, ${['John', 'Bob', 'Jane'][i]}${close} <${email}>`);
      const recipients = parseNameList(parts.join(separator));
      expect(recipients.map(r => r.email)).toEqual(expected);
      expect(recipients.map(r => r.display?.kind === 'person' && r.display.family)).toEqual(['Doe', 'Doe', 'Doe']);
    }
  });

  it('recognizes completed SMTP and mailto recipients before a plain name', () => {
    for (const input of ['Jane <SMTP:jane@example.com>, Bob', 'Jane [mailto:jane@example.com?subject=Hi], Bob']) {
      const recipients = parseNameList(input);
      expect(recipients).toHaveLength(2);
      expect(recipients[0].email).toBe('jane@example.com');
      expect(recipients[1].display).toMatchObject({ given: 'Bob' });
    }
  });

  it('preserves reversed display names with titles in lists', () => {
    const recipients = parseNameList('van der Berg, Dr. John; Smith, Prof. Jane');
    expect(recipients).toHaveLength(2);
    expect(recipients[0].display).toMatchObject({ given: 'John', family: 'van der Berg', honorific: 'Dr.' });
    expect(recipients[1].display).toMatchObject({ given: 'Jane', family: 'Smith', honorific: 'Prof.' });
  });

  it.each(['"', '“', '”', "'", '(', '[', '<', ')', ']', '>'])('reports unmatched %s without losing the original list', delimiter => {
    const raw = `${delimiter}Jane <jane@example.com>; Bob <bob@example.com>`;
    const result = parseNameList(raw);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ raw, meta: { confidence: 0, warningCodes: ['MALFORMED_RECIPIENT'] } });
    expect(result[0].email).toBeUndefined();
    expect(result[0].meta.warningDetails?.[0]).toMatchObject({ index: 0, token: delimiter });
  });
});

describe('compound member preservation', () => {
  it.each(['&', 'and', '+', 'et', '/', '|', ';'])('retains all members across %s connectors and suffixes', connector => {
    for (const surname of ['Smith', 'van der Berg', "O'Connor"]) {
      for (const suffix of ['', ', Jr.', ', PhD']) {
        const names = ['Bob', 'Mary', 'Jane', 'Alex'];
        const input = [...names.slice(0, -1), `${names[names.length - 1]} ${surname}${suffix}`].join(` ${connector} `);
        const entity = parseName(input);
        expect(entity.kind, input).toBe('compound');
        if (entity.kind !== 'compound') continue;
        expect(entity.members.map(m => m.kind === 'person' && m.given)).toEqual(names);
        expect(entity.members.map(m => m.kind === 'person' && m.family)).toEqual(names.map(() => surname));
        const formatted = formatName(entity, { ...plain, middle: 'full', suffix: 'include' });
        for (const name of names) expect(formatted).toContain(name);
        if (suffix) {
          expect(entity.members[3]).toMatchObject({ suffix: suffix.slice(2) });
          expect(formatted.replace(/\./g, '')).toContain(suffix.slice(2).replace(/\./g, ''));
        }
        expect(formatName(entity, { ...plain, preset: 'firstOnly' })).not.toContain(surname);
      }
    }
  });

  it.each(['John "Rock and Roll" Smith', 'John “Rock & Roll” Smith', 'John (sales and support) Smith'])('protects connectors inside annotations: %s', input => {
    expect(parseName(input)).toMatchObject({ kind: 'person', given: 'John', family: 'Smith' });
    expect(formatName(input, { ...plain, preset: 'formalShort' })).toBe('Smith');
  });

  it('handles escaped nickname quotes and subsequent members', () => {
    const entity = parseName(String.raw`John "Rock \"and\" Roll" Smith & Jane Smith & Alex Smith`);
    expect(entity.kind).toBe('compound');
    if (entity.kind !== 'compound') return;
    expect(entity.members).toHaveLength(3);
    expect(entity.members[0]).toMatchObject({ given: 'John', nickname: 'Rock "and" Roll', family: 'Smith' });
  });

  it('supports plural honorifics and distinct explicit surnames', () => {
    const shared = parseName('Drs. Bob and Mary and Jane Smith');
    expect(shared.kind === 'compound' && shared.members.map(m => m.kind === 'person' && m.honorific))
      .toEqual(['Dr.', 'Dr.', 'Dr.']);
    const distinct = parseName('Bob Jones & Mary Smith & Jane Brown');
    expect(distinct.kind === 'compound' && distinct.sharedFamily).toBeUndefined();
    expect(formatName(distinct, plain)).toBe('Bob Jones & Mary Smith & Jane Brown');
  });
});

describe('name boundaries and explicit input options', () => {
  it.each('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''))('treats %s. as a middle initial across titles and suffixes', initial => {
    for (const prefix of ['', 'Dr. ', 'Prof. ']) {
      for (const suffix of ['', ', Jr.', ', PhD']) {
        const input = `${prefix}John ${initial}. Smith${suffix}`;
        expect(parseName(input)).toMatchObject({ given: 'John', middle: `${initial}.`, family: 'Smith' });
        expect(parsePersonName(input)).toMatchObject({ first: 'John', middle: `${initial}.`, last: 'Smith' });
        expect(isParticle(`${initial}.`)).toBe(false);
        expect(formatName(input, { ...plain, preset: 'formalShort' })).toBe(`${prefix}Smith`);
      }
    }
  });

  it.each(['Dr.', 'Prof.', 'Mr.'])('extracts %s on the given side of reversed names', honorific => {
    for (const family of ['Smith', 'van der Berg', '王']) {
      const input = `${family}, ${honorific} John Q., Jr., PhD`;
      expect(parseName(input)).toMatchObject({ honorific, given: 'John', middle: 'Q.', family, suffix: 'Jr., PhD', reversed: true });
      expect(formatName(input, { ...plain, preset: 'formalShort' })).toBe(`${honorific} ${family}`);
    }
  });

  it.each(['Prince', 'Madonna', '王'])('keeps mononym %s usable in formalShort', input => {
    expect(formatName(input, { ...plain, preset: 'formalShort' })).toBe(input);
    expect(formatName(parseName(input), { ...plain, preset: 'formalShort' })).toBe(input);
  });

  it.each([['王', '小明'], ['山田', '太郎'], ['Kim', 'Minji']])('accepts explicit family-first input %s %s', (family, given) => {
    const entity = parseName(`${family} ${given}`, { inputOrder: 'family-given' });
    expect(entity).toMatchObject({ family, given });
    expect(formatName(entity, plain)).toBe(`${given} ${family}`);
    expect(parseName(`${given} ${family}`, { inputOrder: 'given-family' })).toMatchObject({ given, family });
  });

  it('uses authoritative parts for compound given names and surnames', () => {
    const entity = parseName('Dr. María del Carmen García López', {
      personParts: { given: 'María del Carmen', family: 'García López' },
    });
    expect(entity).toMatchObject({ honorific: 'Dr.', given: 'María del Carmen', family: 'García López' });
    if (entity.kind !== 'person') throw new Error('Expected a person');
    expect(entity.middle).toBeUndefined();
    expect(entity.alternatives).toBeUndefined();
    expect(entity.meta.warningCodes).toBeUndefined();
    expect(formatName(entity, { ...plain, preset: 'firstOnly' })).toBe('María del Carmen');
    expect(() => parseName('John Smith', { personParts: {} })).toThrow('personParts');
  });

  it('normalizes canonical Unicode spellings while preserving raw input', () => {
    const composed = 'José García';
    const decomposed = composed.normalize('NFD');
    const a = parseName(composed), b = parseName(decomposed);
    expect({ ...b, meta: { ...b.meta, raw: composed } }).toEqual(a);
    expect(b.meta.raw).toBe(decomposed);
    expect(formatName(b, plain)).toBe(composed);
  });

  it.each(['12345', '!!!', '１２３', '---'])('offers optional validation for %s', input => {
    expect(parseName(input).kind).toBe('person');
    expect(parseName(input, { validation: 'warn' })).toMatchObject({ kind: 'person', meta: { warningCodes: ['INVALID_NAME'] } });
    expect(parseName(input, { validation: 'reject' })).toMatchObject({ kind: 'rejected', rejectedAs: 'person' });
  });
  it.each(['王', 'محمد علي', "D'Arcy O'Connor", '李 小明', 'X Æ A-12'])('keeps Unicode and unusual names eligible: %s', input => {
    expect(parseName(input, { validation: 'reject' }).kind).toBe('person');
  });
});

describe('annotations and mixed pronouns', () => {
  it.each(['sales/support', 'HR/IT', 'US/Canada', 'billing', 'home'])('preserves %s as a note', note => {
    const input = `Alex Smith (${note})`;
    expect(extractPronouns(input).pronouns).toBeUndefined();
    expect(parseName(input)).toMatchObject({ given: 'Alex', family: 'Smith', annotations: [note] });
    expect(formatName(input, { ...plain, preset: 'expandedFull' })).toBe('Alex Smith');
  });

  it.each(['Alex Smith (they/them)', 'Smith, Alex (they/them)', 'Alex [they/them] Smith'])('keeps explicit pronouns separate from names: %s', input => {
    const entity = parseName(input);
    expect(entity).toMatchObject({ given: 'Alex', family: 'Smith', pronouns: { id: 'they' } });
    expect(formatName(input, { ...plain, preset: 'expandedFull' })).toBe('Alex Smith');
    expect(getPronouns(entity).id).toBe('they');
  });

  it('keeps expanded names, pronouns, and notes together without confusion', () => {
    const entity = parseName('Thomas A. (Thomas Alva) Edison (billing) (he/him)');
    expect(entity).toMatchObject({ fullGiven: 'Thomas Alva', annotations: ['billing'], pronouns: { id: 'he' } });
    expect(formatName(entity, { ...plain, preset: 'expandedFull' })).toBe('Thomas Alva Edison');
    expect(getPronounsForEntity(entity).id).toBe('he');
    expect(getPronouns(entity, { explicitPronouns: 'they/them' }).id).toBe('they');
  });

  it.each(['she/they', 'they/she', 'he/she', 'he/they/she', 'she/her/they/them'])('retains accepted sets and valid grammatical forms: %s', spec => {
    const mixed = getPronounSet(spec);
    expect(mixed.acceptedSets!.length).toBeGreaterThan(1);
    const first = getPronounSet(spec.split('/')[0]);
    for (const role of ['subject', 'object', 'possessiveDeterminer', 'possessivePronoun', 'reflexive'] as const) {
      expect(mixed[role]).toBe(first[role]);
    }
    expect(fillPronounTemplate('{{subject}} signed {{possDet}} name.', mixed)).toBe(`${first.subject} signed ${first.possessiveDeterminer} name.`);
    expect(extractPronouns(`Alex (${spec})`).pronouns?.acceptedSets).toEqual(mixed.acceptedSets);
    expect(pronounsToGenderHint(spec)).toBe('unknown');
    const copied = getPronounSet(mixed);
    copied.acceptedSets![0].subject = 'changed';
    expect(mixed.acceptedSets![0].subject).toBe(first.subject);
  });

  it('requires stronger evidence for automatic custom-pronoun extraction', () => {
    expect(extractPronouns('Alex (foo/bar)').pronouns).toBeUndefined();
    expect(getPronounSet('foo/bar')).toMatchObject({ subject: 'foo', object: 'bar' });
    expect(extractPronouns('Alex (ve/ver/vis/vis/verself)').pronouns?.subject).toBe('ve');
  });
});
