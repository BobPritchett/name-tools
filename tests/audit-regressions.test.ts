import { describe, expect, it, beforeAll } from 'vitest';
import {
  parseName,
  parsePersonName,
  parseNameList,
  formatName,
  getLastName,
  getNickname,
  getPronounSet,
  extractPronouns,
  hasPronouns,
  pronounsToGenderHint,
  formatPronoun,
  fillPronounTemplateSmart,
  getPronouns,
  getPronounsForPerson,
} from '../src';
import type { PersonName } from '../src';
import { GenderDB, createGivenNameEvidenceProvider } from '../src/gender/GenderDB';
import { decodeGenderData } from '../src/gender/data/coverage95';

describe('audit regressions: prefix/suffix context isolation & ambiguous titles', () => {
  it.each([
    ['Ma Lin', 'Ma', 'Lin'],
    ['Md Rahman', 'Md', 'Rahman'],
    ['Ba Demba', 'Ba', 'Demba'],
    ['Pe Lin', 'Pe', 'Lin'],
    ['Jr Smith', 'Jr', 'Smith'],
    ['PhD Smith', 'PhD', 'Smith'],
  ])('does not treat suffix-only tokens as prefixes: %s', (input, given, family) => {
    const entity = parseName(input);
    expect(entity.kind).toBe('person');
    if (entity.kind !== 'person') return;
    expect(entity.honorific).toBeUndefined();
    expect(entity.given).toBe(given);
    expect(entity.family).toBe(family);
  });

  it('does not hijack single-letter initials or foreign abbreviations in default en locale', () => {
    expect(parseName('M. Night Shyamalan')).toMatchObject({
      kind: 'person',
      honorific: undefined,
      given: 'M.',
      middle: 'Night',
      family: 'Shyamalan',
    });
    expect(formatName('M. Night Shyamalan')).toBe('M. N. Shyamalan');

    expect(parseName('K. Rowling')).toMatchObject({
      kind: 'person',
      honorific: undefined,
      given: 'K.',
      family: 'Rowling',
    });
    expect(formatName('K. Rowling', { preset: 'formalFull' })).toBe('K. Rowling');

    expect(parseName('He Jiankui')).toMatchObject({
      kind: 'person',
      honorific: undefined,
      given: 'He',
      family: 'Jiankui',
    });

    expect(parseName('Pan Wei')).toMatchObject({
      kind: 'person',
      honorific: undefined,
      given: 'Pan',
      family: 'Wei',
    });

    expect(parseName('Ka Ming Wong')).toMatchObject({
      kind: 'person',
      honorific: undefined,
      given: 'Ka',
    });
  });

  it('still recognizes explicit uppercase HE / H.E. honorific', () => {
    expect(parseName('HE John Smith')).toMatchObject({
      kind: 'person',
      honorific: 'HE',
      given: 'John',
      family: 'Smith',
    });
    expect(parseName('H.E. Jane Doe')).toMatchObject({
      kind: 'person',
      honorific: 'H.E.',
      given: 'Jane',
      family: 'Doe',
    });
  });

  it.each([
    ['Dean Martin', 'Dean', 'Martin'],
    ['Earl Warren', 'Earl', 'Warren'],
    ['Duke Ellington', 'Duke', 'Ellington'],
    ['Don Draper', 'Don', 'Draper'],
    ['Justice Smith', 'Justice', 'Smith'],
    ['Major Garrett', 'Major', 'Garrett'],
    ['Bishop Briggs', 'Bishop', 'Briggs'],
    ['Dom DeLuise', 'Dom', 'DeLuise'],
  ])('preserves ambiguous title-names as given names in 2-token names: %s', (input, given, family) => {
    const entity = parseName(input);
    expect(entity.kind).toBe('person');
    if (entity.kind !== 'person') return;
    expect(entity.honorific).toBeUndefined();
    expect(entity.given).toBe(given);
    expect(entity.family).toBe(family);
    expect(formatName(input)).toBe(input);
  });

  it('still extracts ambiguous titles when followed by 2+ name tokens or punctuated', () => {
    expect(parseName('Dean Robert Smith')).toMatchObject({
      kind: 'person',
      honorific: 'Dean',
      given: 'Robert',
      family: 'Smith',
    });
    expect(parseName('Major John Smith')).toMatchObject({
      kind: 'person',
      honorific: 'Major',
      given: 'John',
      family: 'Smith',
    });
    expect(parseName('Maj. Garrett')).toMatchObject({
      kind: 'person',
      honorific: 'Maj.',
      given: 'Garrett',
    });
    expect(parseName('Maj Smith')).toMatchObject({
      kind: 'person',
      honorific: 'Maj',
      given: 'Smith',
    });
    expect(parseName('The Rev. John Smith')).toMatchObject({
      kind: 'person',
      honorific: 'The Rev.',
      given: 'John',
      family: 'Smith',
    });
    expect(parseName('The Reverend John Smith')).toMatchObject({
      kind: 'person',
      honorific: 'The Reverend',
      given: 'John',
      family: 'Smith',
    });
  });

  it('does not strip 2-letter ALL-CAPS surnames as suffixes', () => {
    for (const [input, given, family] of [
      ['JOHN MA', 'JOHN', 'MA'],
      ['JOHN DO', 'JOHN', 'DO'],
      ['JOHN BA', 'JOHN', 'BA'],
    ]) {
      const entity = parseName(input);
      expect(entity.kind).toBe('person');
      if (entity.kind !== 'person') continue;
      expect(entity.given).toBe(given);
      expect(entity.family).toBe(family);
      expect(entity.suffix).toBeUndefined();
      expect(entity.meta.reasons).toContain('HAS_ALLCAPS');
    }
  });

  it('does not extract prefix honorifics as trailing suffixes', () => {
    const entity = parseName('Smith, Dr.');
    expect(entity.kind).toBe('person');
    if (entity.kind !== 'person') return;
    expect(entity.suffix).toBeUndefined();
  });

  it('keeps multi-word military prefixes as single canonical tokens', () => {
    const parsed = parsePersonName('Lt Col John Smith');
    expect(parsed.prefixTokens).toHaveLength(1);
    expect(parsed.prefixTokens?.[0]).toMatchObject({
      entryId: 'lt_col',
      canonicalShort: 'Lt Col',
      canonicalLong: 'Lieutenant Colonel',
    });
    expect(formatName('Lt Col John Smith', { preset: 'formalFull', prefixForm: 'long' })).toBe(
      'Lieutenant Colonel John Smith'
    );
  });
});

describe('audit regressions: parenthetical heuristic, reversed names & particles', () => {
  it('splits parenthesized nicknames from expanded fullGiven names heuristically', () => {
    expect(parseName('Robert (Bob) Jones')).toMatchObject({
      kind: 'person',
      given: 'Robert',
      nickname: 'Bob',
      fullGiven: undefined,
      family: 'Jones',
    });
    expect(getNickname('Robert (Bob) Jones')).toBe('Bob');
    expect(formatName('Robert (Bob) Jones', { preset: 'preferredDisplay' })).toBe('Bob Jones');

    expect(parseName('William (Bill) Henry Gates III')).toMatchObject({
      kind: 'person',
      given: 'William',
      nickname: 'Bill',
      middle: 'Henry',
      family: 'Gates',
      suffix: 'III',
    });

    expect(parseName('Thomas A. (Thomas Alva) Edison')).toMatchObject({
      kind: 'person',
      given: 'Thomas',
      middle: 'A.',
      fullGiven: 'Thomas Alva',
      nickname: undefined,
      family: 'Edison',
    });
    expect(parseName('Robert (Robert James) Jones')).toMatchObject({
      kind: 'person',
      given: 'Robert',
      fullGiven: 'Robert James',
      nickname: undefined,
      family: 'Jones',
    });
    expect(parseName('William H. (Bill) Gates')).toMatchObject({
      kind: 'person',
      given: 'William',
      middle: 'H.',
      nickname: 'Bill',
      fullGiven: undefined,
      family: 'Gates',
    });
    expect(parseName('William H. (William Henry) Gates')).toMatchObject({
      kind: 'person',
      given: 'William',
      middle: 'H.',
      fullGiven: 'William Henry',
      nickname: undefined,
      family: 'Gates',
    });
    expect(parseName('J. (John) Smith')).toMatchObject({
      kind: 'person',
      given: 'J.',
      fullGiven: 'John',
      nickname: undefined,
      family: 'Smith',
    });
  });

  it('parses mononyms with comma suffixes as forward names, not reversed, while preserving reversed "Li, Ma"', () => {
    expect(parseName('John, PhD')).toMatchObject({
      kind: 'person',
      given: 'John',
      suffix: 'PhD',
      reversed: false,
    });
    expect(parseName('Madonna, III')).toMatchObject({
      kind: 'person',
      given: 'Madonna',
      suffix: 'III',
      reversed: false,
    });
    expect(parseName('Li, Ma')).toMatchObject({
      kind: 'person',
      given: 'Ma',
      family: 'Li',
      suffix: undefined,
      reversed: true,
    });
    expect(parseName('Kim, Do')).toMatchObject({
      kind: 'person',
      given: 'Do',
      family: 'Kim',
      suffix: undefined,
      reversed: true,
    });
  });

  it('extracts space-separated suffixes inside reversed names', () => {
    expect(parseName('Smith, John Jr.')).toMatchObject({
      kind: 'person',
      given: 'John',
      family: 'Smith',
      suffix: 'Jr.',
      middle: undefined,
      reversed: true,
    });
    expect(parseName('Williams, Robert III')).toMatchObject({
      kind: 'person',
      given: 'Robert',
      family: 'Williams',
      suffix: 'III',
      reversed: true,
    });
  });

  it('parses lowercase apostrophe-particle reversed names cleanly', () => {
    expect(parseName("d'Angelo, Maria")).toMatchObject({
      kind: 'person',
      given: 'Maria',
      family: "d'Angelo",
      reversed: true,
    });
    expect(parseName("l'Écuyer, Jean")).toMatchObject({
      kind: 'person',
      given: 'Jean',
      family: "l'Écuyer",
      reversed: true,
    });
  });

  it('records HAS_PAREN_ANNOTATION on reversed names with annotations/pronouns', () => {
    const entity = parseName('Smith, John (he/him)');
    expect(entity.kind).toBe('person');
    if (entity.kind !== 'person') return;
    expect(entity.reversed).toBe(true);
    expect(entity.pronouns?.id).toBe('he');
    expect(entity.meta.reasons).toContain('HAS_PAREN_ANNOTATION');
  });

  it('unifies parseName and parsePersonName on particle boundaries', () => {
    // Standalone particle-led surname
    expect(parseName('van Gogh')).toMatchObject({ kind: 'person', given: undefined, family: 'van Gogh' });
    const legacyVanGogh = parsePersonName('van Gogh');
    expect(legacyVanGogh.first).toBeUndefined();
    expect(legacyVanGogh.last).toBe('van Gogh');

    // Spanish compound given name with interior particle
    expect(parseName('María del Carmen Smith')).toMatchObject({
      kind: 'person',
      given: 'María',
      middle: 'del Carmen',
      family: 'Smith',
    });
    expect(parsePersonName('María del Carmen Smith')).toMatchObject({
      first: 'María',
      middle: 'del Carmen',
      last: 'Smith',
    });

    // Spanish conjunction surname & Portuguese multi-particle surname
    expect(parseName('Pablo Ruiz y Picasso')).toMatchObject({
      kind: 'person',
      given: 'Pablo',
      family: 'Ruiz y Picasso',
    });
    expect(parseName('José Maria de Eça de Queirós')).toMatchObject({
      kind: 'person',
      given: 'José',
      middle: 'Maria',
      family: 'de Eça de Queirós',
    });

    // High-collision capitalized tokens (Li/Do) should not swallow surnames, while La/Le/Al bind before surnames
    expect(parseName('Mary Li Chen')).toMatchObject({
      kind: 'person',
      given: 'Mary',
      middle: 'Li',
      family: 'Chen',
    });
    expect(parseName('Ahmed Al Maktoum')).toMatchObject({
      kind: 'person',
      given: 'Ahmed',
      family: 'Al Maktoum',
    });
    expect(parseName('Al Pacino')).toMatchObject({
      kind: 'person',
      given: 'Al',
      family: 'Pacino',
    });
    expect(parseName('Fiorello La Guardia')).toMatchObject({
      kind: 'person',
      given: 'Fiorello',
      family: 'La Guardia',
    });
    expect(parseName('Marine Le Pen')).toMatchObject({
      kind: 'person',
      given: 'Marine',
      family: 'Le Pen',
    });
    expect(parseName('Ursula Le Guin')).toMatchObject({
      kind: 'person',
      given: 'Ursula',
      family: 'Le Guin',
    });
    expect(formatName('Marine Le Pen', { preset: 'alphabetical' })).toBe('Le Pen, Marine');
    // 2-letter uppercase given initials should not be flipped as French ALL-CAPS surnames
    expect(parseName('DJ Khaled')).toMatchObject({
      kind: 'person',
      given: 'DJ',
      family: 'Khaled',
      reversed: false,
    });
    expect(parseName('TJ Miller')).toMatchObject({
      kind: 'person',
      given: 'TJ',
      family: 'Miller',
      reversed: false,
    });
    expect(parseName('JD Vance')).toMatchObject({
      kind: 'person',
      given: 'JD',
      family: 'Vance',
      reversed: false,
    });
  });

  it('tokenizes multi-word particles as particle tokens and supports all particles in ignoreLeading filing', () => {
    const oscar = parseName('Oscar de la Hoya');
    expect(oscar.kind).toBe('person');
    if (oscar.kind === 'person') {
      expect(oscar.tokens).toEqual([
        { type: 'given', value: 'Oscar' },
        { type: 'particle', value: 'de' },
        { type: 'particle', value: 'la' },
        { type: 'family', value: 'Hoya' },
      ]);
    }

    expect(formatName('Hilma af Klint', { preset: 'indexName', particleFiling: 'ignoreLeading' })).toBe(
      'Klint, Hilma af'
    );
    expect(formatName('Wernher von der Leyen', { preset: 'indexName', particleFiling: 'ignoreLeading' })).toBe(
      'Leyen, Wernher von der'
    );
    expect(formatName('Leonardo della Robbia', { preset: 'indexName', particleFiling: 'ignoreLeading' })).toBe(
      'Robbia, Leonardo della'
    );
  });

  it('treats undotted middle initials cleanly without double-surname warnings', () => {
    const entity = parseName('Harry S Truman');
    expect(entity.kind).toBe('person');
    if (entity.kind !== 'person') return;
    expect(entity.given).toBe('Harry');
    expect(entity.middle).toBe('S');
    expect(entity.family).toBe('Truman');
    expect(entity.meta.warningCodes).toBeUndefined();
  });

  it('uses 4-token givenNameEvidence cleanly and omits empty particles on personParts', () => {
    const db = new GenderDB(decodeGenderData());
    const evidence = createGivenNameEvidenceProvider(db);

    const jose = parseName('José María García López', { givenNameEvidence: evidence });
    expect(jose.kind).toBe('person');
    if (jose.kind === 'person') {
      expect(jose.given).toBe('José');
      expect(jose.middle).toBe('María');
      expect(jose.family).toBe('García López');
      expect(jose.meta.warningCodes).toContain('GIVEN_NAME_EVIDENCE_USED');
    }

    const unfound = parseName('Aarav Vikram Patel Sharma', {
      givenNameEvidence: () => ({ found: false }),
    });
    expect(unfound.kind).toBe('person');
    if (unfound.kind === 'person') {
      expect(unfound.meta.warningCodes).toContain('AMBIGUOUS_MIDDLE_OR_FAMILY');
      expect(unfound.meta.warningCodes).toContain('LOSSY_DISPLAY_RISK');
      expect(unfound.alternatives?.length).toBeGreaterThan(0);
    }

    const explicit = parseName('Dr. María del Carmen García López', {
      personParts: { given: 'María del Carmen', family: 'García López' },
    });
    expect(explicit.kind).toBe('person');
    if (explicit.kind === 'person') {
      expect(explicit.particles).toBeUndefined();
    }
  });
});

describe('audit regressions: classifier, normalization, org, family & compound', () => {
  it('preserves HAS_ALLCAPS and HAS_EMAIL_OR_HANDLE reasons on classified entities', () => {
    const caps = parseName('JOHN SMITH');
    expect(caps.kind).toBe('person');
    expect(caps.meta.reasons).toContain('HAS_ALLCAPS');

    const withEmail = parseName('John Smith <john@example.com>');
    expect(withEmail.kind).toBe('person');
    expect(withEmail.meta.reasons).toContain('HAS_EMAIL_OR_HANDLE');

    // Uncased scripts are not flagged as HAS_ALLCAPS
    expect(parseName('王 小明').meta.reasons).not.toContain('HAS_ALLCAPS');
  });

  it('preserves tight brand ampersands and email plus-tags during normalization', () => {
    const att = parseName('AT&T Inc.');
    expect(att.kind).toBe('organization');
    if (att.kind === 'organization') {
      expect(att.baseName).toBe('AT&T');
    }
    expect(parseName('user+tag@example.com').meta.normalized).toBe('user+tag@example.com');
  });

  it('fixes organization legal suffixes, annotations, c/o, d/b/a, and false positives', () => {
    const llp = parseName('Acme, LLP');
    expect(llp.kind).toBe('organization');
    if (llp.kind === 'organization') {
      expect(llp.baseName).toBe('Acme');
      expect(llp.legalForm).toBe('LLP');
    }
    expect(formatName('Acme, LLP', { preset: 'alphabetical' })).toBe('Acme, LLP');

    expect(parseName('Acme S.p.A.').kind).toBe('organization');
    expect(parseName('Acme S.r.l.').kind).toBe('organization');
    expect(parseName('Acme Pty Ltd').kind).toBe('organization');
    expect(parseName('Ford Motor Co').kind).toBe('organization');

    expect(parseName('Acme LLC (Accounts Payable)')).toMatchObject({
      kind: 'organization',
      baseName: 'Acme',
      legalForm: 'LLC',
    });
    expect(parseName('Acme LLC c/o John Smith')).toMatchObject({
      kind: 'organization',
      baseName: 'Acme',
      legalForm: 'LLC',
    });

    expect(parseName('Rocket Rentals (d/b/a Acme LLC)')).toMatchObject({
      kind: 'organization',
      baseName: 'Rocket Rentals',
      aka: ['Acme LLC'],
    });

    // Person aka must NOT become organization
    expect(parseName('Robert Zimmerman aka Bob Dylan').kind).toBe('person');
    // Title-case surname "Sa" and reversed initials "Bell, A.G." / "Jackson, S.L." must NOT become organizations
    expect(parseName('Maria Sa')).toMatchObject({ kind: 'person', given: 'Maria', family: 'Sa' });
    expect(parseName('Bell, A.G.')).toMatchObject({ kind: 'person', given: 'A.G.', family: 'Bell', reversed: true });
    expect(parseName('Jackson, S.L.')).toMatchObject({ kind: 'person', given: 'S.L.', family: 'Jackson', reversed: true });
    expect(parseName('Acme Co., Ltd.')).toMatchObject({ kind: 'organization', legalForm: 'Ltd' });
    // Bare generic tokens become unknown
    expect(parseName('Trust').kind).toBe('unknown');
    expect(parseName('Bank').kind).toBe('unknown');
    expect(parseName('Family').kind).toBe('unknown');
    expect(parseName('The Family').kind).toBe('unknown');

    // Normalized org display strips excess spaces and embedded email
    expect(formatName('Acme   Inc. <ap@acme.com>')).toBe('Acme Inc.');
  });

  it('tightens family & unknown classification', () => {
    expect(parseName('The Smith Family (cabin)')).toMatchObject({
      kind: 'family',
      familyName: 'Smith',
    });
    expect(parseName('The Garcías')).toMatchObject({
      kind: 'family',
      familyName: 'Garcías',
    });
    expect(parseName('The United States').kind).toBe('unknown');
    expect(parseName('The Rolling Stones').kind).toBe('unknown');
    expect(parseName('The Cure').kind).toBe('unknown');
    expect(parseName('Research & Development').kind).toBe('unknown');
    expect(parseName('Smith & Sons').kind).toBe('unknown');
    expect(parseName('Smith Family & Friends').kind).toBe('unknown');
  });

  it('fixes compound paired honorifics, connectors, Oxford comma, and particles', () => {
    const jrCouple = parseName('Mr. & Mrs. John Smith Jr.');
    expect(jrCouple.kind).toBe('compound');
    if (jrCouple.kind === 'compound') {
      expect(jrCouple.sharedFamily).toBe('Smith');
      expect(jrCouple.members[0]).toMatchObject({ honorific: 'Mr.', given: 'John', family: 'Smith', suffix: 'Jr.' });
      expect(jrCouple.members[1]).toMatchObject({ honorific: 'Mrs.', family: 'Smith' });
    }

    const midCouple = parseName('Mr. & Mrs. John Q. Smith');
    expect(midCouple.kind).toBe('compound');
    if (midCouple.kind === 'compound') {
      expect(midCouple.sharedFamily).toBe('Smith');
      expect(midCouple.members[0]).toMatchObject({ given: 'John', middle: 'Q.', family: 'Smith' });
    }

    const drAndMrs = parseName('Dr. and Mrs. John Smith');
    expect(drAndMrs.kind === 'compound' && drAndMrs.connector).toBe('and');

    expect(parseName('Prof. & Mrs. John Smith').kind).toBe('compound');
    expect(parseName('Rev. & Mrs. John Smith').kind).toBe('compound');
    expect(parseName('Sir & Lady Churchill').kind).toBe('compound');
    expect(parseName('John & Mary Brothers')).toMatchObject({ kind: 'compound', sharedFamily: 'Brothers' });
    expect(parseName('M & M Smith')).toMatchObject({
      kind: 'compound',
      sharedFamily: 'Smith',
      members: [{ given: 'M', family: 'Smith' }, { given: 'M', family: 'Smith' }],
    });
    const mrMrsJr = parseName('Mr. & Mrs. Smith Jr.');
    expect(mrMrsJr.kind).toBe('compound');
    if (mrMrsJr.kind === 'compound') {
      expect(mrMrsJr.sharedFamily).toBe('Smith');
      expect(mrMrsJr.members[0]).toMatchObject({ honorific: 'Mr.', family: 'Smith', suffix: 'Jr.' });
      expect(mrMrsJr.members[1]).toMatchObject({ honorific: 'Mrs.', family: 'Smith' });
    }

    const oxford = parseName('John, Jane, and Bob Smith');
    expect(oxford.kind).toBe('compound');
    if (oxford.kind === 'compound') {
      expect(oxford.sharedFamily).toBe('Smith');
      expect(oxford.members.map(m => m.kind === 'person' && m.given)).toEqual(['John', 'Jane', 'Bob']);
    }

    const particleCouple = parseName('Bob & Mary van Gogh');
    expect(particleCouple.kind).toBe('compound');
    if (particleCouple.kind === 'compound') {
      expect((particleCouple.members[0] as PersonName).particles).toEqual(['van']);
    }

    // formalShort with mixed prefixes does not silently drop Mary
    const shortMixed = formatName('Dr. Bob & Mary Smith', { preset: 'formalShort' });
    expect(shortMixed).toContain('Dr.');
    expect(shortMixed).toContain('Mary');
    expect(shortMixed).toContain('Smith');
  });
});

describe('audit regressions: list parsing, email extraction & formatting', () => {
  it('splits ordinary comma-separated forward names, particle-like first names, and titles', () => {
    expect(parseNameList('Jane Doe, Alice Johnson').map(r => r.raw)).toEqual(['Jane Doe', 'Alice Johnson']);
    expect(parseNameList('Elena Rostova, Marcus Vance').map(r => r.raw)).toEqual(['Elena Rostova', 'Marcus Vance']);
    expect(parseNameList('Dr. Alice Johnson, Dr. Jane Doe').map(r => r.raw)).toEqual(['Dr. Alice Johnson', 'Dr. Jane Doe']);
    expect(parseNameList('Smith, John, Jane Doe').map(r => r.raw)).toEqual(['Smith, John', 'Jane Doe']);
    expect(parseNameList('Van Morrison, Bob Dylan').map(r => r.raw)).toEqual(['Van Morrison', 'Bob Dylan']);
    expect(parseNameList('John Smith, Bob').map(r => r.raw)).toEqual(['John Smith', 'Bob']);
    expect(parseNameList('Van Buren, Martin').map(r => r.raw)).toEqual(['Van Buren, Martin']);
  });

  it('keeps reversed names with headers, particles, and arbitrary suffixes intact', () => {
    expect(parseNameList('Smith, John, M.Sc.')).toHaveLength(1);
    expect(parseNameList('Smith, John, Ed.D.')).toHaveLength(1);
    expect(parseNameList('To: van der Berg, Jan')).toHaveLength(1);
    expect(parseNameList('To: van der Berg, Jan')[0].display).toMatchObject({
      kind: 'person',
      given: 'Jan',
      family: 'van der Berg',
      reversed: true,
    });
  });

  it('handles Dutch leading-apostrophe surnames, parenthesized emails, mailto queries, and numeric TLDs', () => {
    const dutch = parseNameList("Jan 't Hooft <jan@example.com>; Jane Doe <jane@example.com>");
    expect(dutch).toHaveLength(2);
    expect(dutch.map(r => r.email)).toEqual(['jan@example.com', 'jane@example.com']);

    const parenEmail = parseNameList('John Smith (john@example.com)');
    expect(parenEmail).toHaveLength(1);
    expect(parenEmail[0].email).toBe('john@example.com');
    expect(parenEmail[0].display?.meta.raw).toBe('John Smith');

    const nickAndEmail = parseNameList('John Smith (Jack) (john@example.com)');
    expect(nickAndEmail).toHaveLength(1);
    expect(nickAndEmail[0].email).toBe('john@example.com');
    expect(nickAndEmail[0].display).toMatchObject({ kind: 'person', given: 'John', nickname: 'Jack', family: 'Smith' });

    const mailtoQuery = parseNameList('mailto:john@example.com?subject=Hello, World&body=A;B');
    expect(mailtoQuery).toHaveLength(1);
    expect(mailtoQuery[0].email).toBe('john@example.com');

    const mailtoSemi = parseNameList('mailto:a@x.com?subject=Hi; bob@x.com');
    expect(mailtoSemi).toHaveLength(2);
    expect(mailtoSemi.map(r => r.email)).toEqual(['a@x.com', 'bob@x.com']);

    const numericTld = parseNameList('user@foo.123');
    expect(numericTld[0].email).toBeUndefined();
    expect(numericTld[0].meta.warningCodes).toContain('INVALID_EMAIL');

    const longLocal = parseNameList(`${'a'.repeat(65)}@example.com`);
    expect(longLocal[0].email).toBeUndefined();
    expect(longLocal[0].meta.warningCodes).toContain('INVALID_EMAIL');
  });

  it('fixes formatName empty string, order:auto couples, preserve composition, and multi-prefix NBSP', () => {
    expect(formatName('')).toBe('');
    expect(formatName('   ')).toBe('');
    expect(formatName(['', 'John Smith', 'Jane Doe'], { join: 'list' })).toBe('John Smith and Jane Doe');
    expect(formatName(['', 'John Smith'], { join: 'couple' })).toBe('John Smith');
    expect(formatName(['John Smith', 'Mary Smith'], { join: 'couple', order: 'auto' })).toBe('John and Mary Smith');
    expect(formatName('rev john smith', { preset: 'formalFull', prefixForm: 'long', punctuation: 'preserve' })).toBe(
      'Reverend john smith'
    );
    expect(formatName({ prefix: 'Dr.', first: 'John', last: 'Smith' }, { preset: 'formalFull', punctuation: 'strip' })).toBe(
      'Dr John Smith'
    );
    expect(formatName('The Smith Family', { preset: 'indexName' })).toBe('Smith Family');
    expect(formatName('Bob & Mary van Gogh', { preset: 'indexName', particleFiling: 'ignoreLeading' })).toBe(
      'Gogh, Bob & Mary van'
    );
    expect(formatName('Prof. Dr. Jane Doe', { preset: 'formalFull', typography: 'ui', noBreak: 'smart' })).toBe(
      'Prof.\u00A0Dr.\u00A0Jane\u00A0Doe'
    );
  });
});

describe('audit regressions: pronouns & GenderDB', () => {
  let db: GenderDB;

  beforeAll(() => {
    db = new GenderDB(decodeGenderData());
  });

  it('aligns extractPronouns/hasPronouns with parseName for brackets and inline positions', () => {
    expect(hasPronouns('Alex Smith [they/them]')).toBe(true);
    expect(extractPronouns('Alex Smith [they/them]')).toMatchObject({
      name: 'Alex Smith',
      pronouns: { id: 'they' },
      rawPronounSpec: 'they/them',
    });
    expect(extractPronouns('Alex (they/them) Smith')).toMatchObject({
      name: 'Alex Smith',
      pronouns: { id: 'they' },
    });
    expect(extractPronouns('Alex Smith (they/them) (billing)')).toMatchObject({
      name: 'Alex Smith (billing)',
      pronouns: { id: 'they' },
    });
  });

  it('supports 3-token mixed pronouns and 4-token standard reflexive specs', () => {
    for (const [spec, expectedIds] of [
      ['she/her/they', ['she', 'they']],
      ['he/him/they', ['he', 'they']],
      ['they/them/she', ['they', 'she']],
      ['she/they/them', ['she', 'they']],
    ] as const) {
      const parsed = parseName(`Alex Smith (${spec})`);
      expect(parsed.kind).toBe('person');
      if (parsed.kind === 'person') {
        expect(parsed.pronouns?.acceptedSets?.map(s => s.id)).toEqual([...expectedIds]);
      }
      expect(getPronounSet(spec).acceptedSets?.map(s => s.id)).toEqual([...expectedIds]);
    }

    expect(getPronounSet('he/him/his/himself')).toMatchObject({ id: 'he', possessivePronoun: 'his' });
    expect(getPronounSet('she/her/hers/herself')).toMatchObject({ id: 'she', possessivePronoun: 'hers' });
    expect(getPronounSet('they/them/theirs/themselves')).toMatchObject({ id: 'they', possessivePronoun: 'theirs' });
  });

  it('fixes title capitalization, smart sentence detection, pronounsToGenderHint, and non-person overrides', () => {
    expect(formatPronoun(getPronounSet('FOO/BAR'), 'subject', { capitalization: 'title' })).toBe('Foo');

    const she = getPronounSet('she');
    expect(fillPronounTemplateSmart('Line 1\n{{subject}} signed.', she)).toBe('Line 1\nShe signed.');
    expect(fillPronounTemplateSmart('"{{subject}} agreed."', she)).toBe('"She agreed."');
    expect(fillPronounTemplateSmart('Meet Dr. {{subject}} today.', she)).toBe('Meet Dr. she today.');
    expect(fillPronounTemplateSmart('The answer was no. {{subject}} left.', getPronounSet('they'))).toBe(
      'The answer was no. They left.'
    );
    expect(fillPronounTemplateSmart('We met John Jr. {{subject}} smiled.', she)).toBe(
      'We met John Jr. She smiled.'
    );

    expect(pronounsToGenderHint('///')).toBe('unknown');
    expect(getPronouns(parseName('Acme Inc.'), { explicitPronouns: 'it/its' }).id).toBe('it');
  });

  it('supports diacritic-folded & trimmed GenderDB lookups, threshold clamping, and buffer validation', () => {
    expect(db.lookup('José').found).toBe(true);
    expect(db.lookup('María').found).toBe(true);
    expect(db.lookup(' John ').found).toBe(true);
    expect(getPronounsForPerson(parseName('José García') as PersonName, { genderDB: db }).id).toBe('he');
    expect(getPronounsForPerson(parseName('María López') as PersonName, { genderDB: db }).id).toBe('she');

    expect(db.guessGender('Mary', 0)).toBe('female');
    expect(db.guessGender('John', 0.2)).toBe('male');

    expect(() => new GenderDB(new ArrayBuffer(4))).toThrow('Invalid gender data');
    const truncated = new ArrayBuffer(12);
    const view = new DataView(truncated);
    view.setUint32(0, 0x474E4452, true);
    view.setUint32(4, 1000, true);
    expect(() => new GenderDB(truncated)).toThrow('Invalid gender data');
  });
});

describe('audit regressions: security & prototype safety', () => {
  it('handles prototype-pollution keys safely across APIs', () => {
    for (const key of ['constructor', '__proto__', 'toString', 'valueOf']) {
      expect(() => parseName(key)).not.toThrow();
      expect(() => parseNameList(key)).not.toThrow();
      expect(() => formatName(key, { output: 'html' })).not.toThrow();
    }
  });

  it('escapes XSS payloads across all entity kinds in HTML output', () => {
    const xss = '<script>alert(1)</script>';
    for (const input of [
      `${xss} Inc.`,
      `The ${xss} Family`,
      `${xss} & Jane Smith`,
      `${xss}@example.com`,
    ]) {
      const html = formatName(input, { output: 'html' });
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;');
    }
  });
});

describe('review panel regressions: all 10 findings', () => {
  it('1. does not turn single people into paired-honorific compounds', () => {
    for (const input of ['Gene M. Smith', 'Dr E M Forster', 'Mem Fox', 'Mr. Em Jones', 'Dr. Emme Smith']) {
      expect(parseName(input).kind).toBe('person');
    }
    expect(parseName('Gene M. Smith')).toMatchObject({
      kind: 'person',
      given: 'Gene',
      middle: 'M.',
      family: 'Smith',
    });
    expect(formatName('Gene M. Smith', { preset: 'formalShort' })).toBe('Smith');
    expect(parseName('Dr E M Forster')).toMatchObject({
      kind: 'person',
      honorific: 'Dr',
      given: 'E',
      middle: 'M',
      family: 'Forster',
    });
  });

  it('2. does not split reversed couples with two-word second names into three members', () => {
    for (const input of ['Smith, Bill & Mary Ann', 'Smith, John and Mary Jo']) {
      const entity = parseName(input);
      expect(entity.kind).toBe('compound');
      if (entity.kind !== 'compound') continue;
      expect(entity.members).toHaveLength(2);
      expect(entity.members[0]).toMatchObject({ kind: 'person', family: 'Smith' });
    }
    const singleSecond = parseName('Smith, Bill & Mary');
    expect(singleSecond.kind).toBe('compound');
    if (singleSecond.kind === 'compound') {
      expect(singleSecond.members).toHaveLength(2);
      expect(singleSecond.sharedFamily).toBe('Smith');
    }
  });

  it('3. keeps couples surnamed Sales/Crafts/Brothers as compounds while rejecting business groups', () => {
    for (const [input, expectedFamily] of [
      ['John & Mary Sales', 'Sales'],
      ['Tom and Linda Crafts', 'Crafts'],
      ['John and Jane Brothers', 'Brothers'],
      ['Bob & Sue Media', 'Media'],
    ] as const) {
      const entity = parseName(input);
      expect(entity.kind).toBe('compound');
      if (entity.kind === 'compound') {
        expect(entity.sharedFamily).toBe(expectedFamily);
      }
    }
    for (const input of ['Research & Development', 'Smith & Sons', 'Arts & Crafts', 'Smith Family & Friends']) {
      expect(parseName(input).kind).toBe('unknown');
    }
  });

  it('4. does not reverse 2-letter ALL-CAPS given initials and keeps J&M Smith as compound', () => {
    expect(parseName('JD Vance')).toMatchObject({ kind: 'person', given: 'JD', family: 'Vance', reversed: false });
    expect(parseName('AJ Brown')).toMatchObject({ kind: 'person', given: 'AJ', family: 'Brown', reversed: false });
    expect(getLastName('JD Vance')).toBe('Vance');

    const jm = parseName('J&M Smith');
    expect(jm.kind).toBe('compound');
    if (jm.kind === 'compound') {
      expect(jm.members).toHaveLength(2);
      expect(jm.sharedFamily).toBe('Smith');
    }
    expect(parseName('AT&T Inc.')).toMatchObject({ kind: 'organization', baseName: 'AT&T' });
    expect(parseName('H&M').kind).not.toBe('compound');
    expect(parseName('H&M').meta.normalized).toBe('H&M');
  });

  it('5. keeps capitalized particle given names (Van/Mac/Della/Des) as given names', () => {
    for (const [input, given, family] of [
      ['Van Morrison', 'Van', 'Morrison'],
      ['Mac Jones', 'Mac', 'Jones'],
      ['Della Reese', 'Della', 'Reese'],
      ['Des Lynam', 'Des', 'Lynam'],
    ] as const) {
      expect(parseName(input)).toMatchObject({ kind: 'person', given, family });
    }
    expect(formatName('Van Morrison', { preset: 'firstOnly' })).toBe('Van');
    // Multi-word capitalized particles and lowercase particles still form surnames
    expect(parseName('van Gogh')).toMatchObject({ kind: 'person', given: undefined, family: 'van Gogh' });
    expect(parseName('Van der Berg')).toMatchObject({ kind: 'person', given: undefined, family: 'Van der Berg' });
  });

  it('6. does not misparse Care of / Attention inside company names and strips c/o from persons', () => {
    for (const input of [
      'Home Care of America LLC',
      'Urgent Care of Texas, Inc.',
      'Center for Attention Deficit Disorders Inc',
    ]) {
      expect(parseName(input).kind).toBe('organization');
    }
    expect(parseName('John Smith c/o Acme Inc')).toMatchObject({
      kind: 'person',
      given: 'John',
      family: 'Smith',
      middle: undefined,
    });
  });

  it('7. keeps capitalized Le/La/Al/El bound to surnames', () => {
    expect(parseName('Marine Le Pen')).toMatchObject({ kind: 'person', given: 'Marine', family: 'Le Pen' });
    expect(parseName('Ursula Le Guin')).toMatchObject({ kind: 'person', given: 'Ursula', family: 'Le Guin' });
    expect(parseName('Fiorello La Guardia')).toMatchObject({ kind: 'person', given: 'Fiorello', family: 'La Guardia' });
    expect(parseName('Ahmed Al Maktoum')).toMatchObject({ kind: 'person', given: 'Ahmed', family: 'Al Maktoum' });
  });

  it('8. strips 2-letter credentials in ALL-CAPS 3-token names while protecting 2-token surnames', () => {
    expect(parseName('JOHN SMITH MD')).toMatchObject({
      kind: 'person',
      given: 'JOHN',
      family: 'SMITH',
      middle: undefined,
      suffix: 'MD',
    });
    expect(parseName('JOHN MA')).toMatchObject({
      kind: 'person',
      given: 'JOHN',
      family: 'MA',
      suffix: undefined,
    });
  });

  it('9. does not classify comma + dotted initials/post-nominals as legal forms', () => {
    expect(parseName('Smith, A.G.')).toMatchObject({
      kind: 'person',
      given: 'A.G.',
      family: 'Smith',
      reversed: true,
    });
    expect(parseName('Jane Doe, S.C.')).toMatchObject({
      kind: 'person',
      given: 'Jane',
      family: 'Doe',
      suffix: 'S.C.',
      reversed: false,
    });
    expect(parseName('Jackson, S.L.')).toMatchObject({
      kind: 'person',
      given: 'S.L.',
      family: 'Jackson',
      reversed: true,
    });
    expect(parseName('Servicios Norte S.L.').kind).toBe('organization');
    expect(parseName('Acme, S.A.').kind).toBe('organization');
  });

  it('10. requires commercial cues for unpunctuated trailing Co', () => {
    expect(parseName('Mary Ann Co')).toMatchObject({
      kind: 'person',
      given: 'Mary',
      middle: 'Ann',
      family: 'Co',
    });
    expect(parseName('Juan Miguel Co')).toMatchObject({
      kind: 'person',
      given: 'Juan',
      middle: 'Miguel',
      family: 'Co',
    });
    expect(parseName('Ford Motor Co')).toMatchObject({ kind: 'organization', organizationTermKind: 'co' });
    expect(parseName('The Ford Motor Co')).toMatchObject({ kind: 'organization', organizationTermKind: 'co' });
    expect(parseName('Tiffany & Co')).toMatchObject({ kind: 'organization', organizationTermKind: 'co' });
  });
});
