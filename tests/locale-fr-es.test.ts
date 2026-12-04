import { describe, expect, it } from 'vitest';
import { parseName, parseNameList, formatName } from '../src';

describe('French (fr) locale support', () => {
  it('recognizes French honorifics M., Mme, Mlle, Me, Pr under fr / fr-CA locales', () => {
    expect(parseName('M. Jean Dupont', { locale: 'fr' })).toMatchObject({
      kind: 'person',
      honorific: 'M.',
      given: 'Jean',
      family: 'Dupont',
    });
    expect(formatName('M. Jean Dupont', { locale: 'fr', preset: 'formalFull', prefixForm: 'long' })).toBe(
      'Monsieur Jean Dupont'
    );
    expect(parseName('Me Claire Bernard', { locale: 'fr-CA' })).toMatchObject({
      kind: 'person',
      honorific: 'Me',
      given: 'Claire',
      family: 'Bernard',
    });
    expect(formatName('Me Claire Bernard', { locale: 'fr', preset: 'formalFull', prefixForm: 'long' })).toBe(
      'Maître Claire Bernard'
    );
    expect(parseName('Pr Pierre Moreau', { locale: 'fr' })).toMatchObject({
      kind: 'person',
      honorific: 'Pr',
      given: 'Pierre',
      family: 'Moreau',
    });
  });

  it('handles French couples and plural honorifics', () => {
    const couple = parseName('M. et Mme Jean Dupont', { locale: 'fr' });
    expect(couple.kind).toBe('compound');
    if (couple.kind === 'compound') {
      expect(couple.connector).toBe('et');
      expect(couple.sharedFamily).toBe('Dupont');
      expect(couple.members[0]).toMatchObject({ honorific: 'M.', given: 'Jean', family: 'Dupont' });
      expect(couple.members[1]).toMatchObject({ honorific: 'Mme', family: 'Dupont' });
    }

    const plural = parseName('MM. Jean et Pierre Dupont', { locale: 'fr' });
    expect(plural.kind).toBe('compound');
    if (plural.kind === 'compound') {
      expect(plural.sharedFamily).toBe('Dupont');
      expect(plural.members).toMatchObject([
        { honorific: 'M.', given: 'Jean', family: 'Dupont' },
        { honorific: 'M.', given: 'Pierre', family: 'Dupont' },
      ]);
    }
  });

  it('recognizes French ALL-CAPS surname conventions (given-first and family-first)', () => {
    expect(parseName('Jean DUPONT', { locale: 'fr' })).toMatchObject({
      kind: 'person',
      given: 'Jean',
      family: 'DUPONT',
      reversed: false,
    });
    expect(parseName('DUPONT Jean', { locale: 'fr' })).toMatchObject({
      kind: 'person',
      given: 'Jean',
      family: 'DUPONT',
      reversed: true,
    });
    expect(parseName('Jean-Pierre DE LA FONTAINE', { locale: 'fr' })).toMatchObject({
      kind: 'person',
      given: 'Jean-Pierre',
      family: 'DE LA FONTAINE',
    });
    expect(parseName('DE LA FONTAINE Jean-Pierre', { locale: 'fr' })).toMatchObject({
      kind: 'person',
      given: 'Jean-Pierre',
      family: 'DE LA FONTAINE',
      reversed: true,
    });
  });

  it('detects French families and organizations', () => {
    expect(parseName('Famille Dupont', { locale: 'fr' })).toMatchObject({
      kind: 'family',
      familyWord: 'Famille',
      familyName: 'Dupont',
    });
    expect(parseName('La famille Dupont', { locale: 'fr' })).toMatchObject({
      kind: 'family',
      article: 'La',
      familyWord: 'Famille',
      familyName: 'Dupont',
    });
    expect(parseName('Les Dupont', { locale: 'fr' })).toMatchObject({
      kind: 'family',
      article: 'Les',
      familyName: 'Dupont',
      style: 'pluralSurname',
    });

    expect(parseName('Boulangerie Martin S.A.R.L.', { locale: 'fr' })).toMatchObject({
      kind: 'organization',
      baseName: 'Boulangerie Martin',
      legalForm: 'SARL',
    });
    expect(parseName('Tech Paris S.A.S.U.', { locale: 'fr' })).toMatchObject({
      kind: 'organization',
      legalForm: 'SASU',
    });
    expect(parseName('Université de Lyon', { locale: 'fr' }).kind).toBe('organization');
    expect(parseName('Banque de France', { locale: 'fr' }).kind).toBe('organization');
    expect(parseName('Fondation Curie', { locale: 'fr' }).kind).toBe('organization');
  });

  it('uses French formatting defaults (et, no Oxford comma) and AFNOR particle filing', () => {
    expect(formatName(['Jean Dupont', 'Marie Martin', 'Luc Bernard'], { join: 'list', locale: 'fr' })).toBe(
      'Jean Dupont, Marie Martin et Luc Bernard'
    );
    expect(formatName(['Jean Dupont', 'Marie Dupont'], { join: 'couple', locale: 'fr' })).toBe(
      'Jean et Marie Dupont'
    );
    // AFNOR NF Z 44-001: ignore "de", retain "Du" and "Le"
    expect(formatName('Charles de Gaulle', { preset: 'indexName', particleFiling: 'ignoreLeading', locale: 'fr' })).toBe(
      'Gaulle, Charles de'
    );
    expect(formatName('Pierre Du Pont', { preset: 'indexName', particleFiling: 'ignoreLeading', locale: 'fr' })).toBe(
      'Du Pont, Pierre'
    );
  });
});

describe('Spanish (es) locale support', () => {
  it('resolves Spanish honorifics (Sr. as Señor, Don/Doña, Dra., Arq., Lic.)', () => {
    expect(formatName('Sr. Carlos García', { locale: 'es', preset: 'formalFull', prefixForm: 'long' })).toBe(
      'Señor Carlos García'
    );
    // Contrast with English where Sr. is Sister
    expect(formatName('Sr. Mary Catherine', { locale: 'en', preset: 'formalFull', prefixForm: 'long' })).toBe(
      'Sister Mary Catherine'
    );

    expect(parseName('Don Quixote', { locale: 'es' })).toMatchObject({
      kind: 'person',
      honorific: 'Don',
      given: 'Quixote',
    });
    expect(parseName('Doña Sofía Martínez', { locale: 'es-MX' })).toMatchObject({
      kind: 'person',
      honorific: 'Doña',
      given: 'Sofía',
      family: 'Martínez',
    });
    expect(parseName('Dra. Ana López', { locale: 'es' })).toMatchObject({
      kind: 'person',
      honorific: 'Dra.',
      given: 'Ana',
      family: 'López',
    });
    expect(parseName('Arq. Luis Morales', { locale: 'es' })).toMatchObject({
      kind: 'person',
      honorific: 'Arq.',
      given: 'Luis',
      family: 'Morales',
    });
  });

  it('defaults 3-token names in es locale to compound family with alternatives/warnings', () => {
    const entity = parseName('Gabriel García Márquez', { locale: 'es' });
    expect(entity.kind).toBe('person');
    if (entity.kind !== 'person') return;
    expect(entity.given).toBe('Gabriel');
    expect(entity.middle).toBeUndefined();
    expect(entity.family).toBe('García Márquez');
    expect(entity.alternatives?.map(a => a.interpretation)).toEqual([
      'given-additional-family',
      'given-compound-family',
    ]);
    expect(entity.meta.warningCodes).toContain('AMBIGUOUS_MIDDLE_OR_FAMILY');
    expect(formatName(entity, { preset: 'indexName' })).toBe('García Márquez, Gabriel');
  });

  it('handles Spanish couples (y/e, Sr. y Sra., Sres.) without breaking Ruiz y Picasso', () => {
    const coupleY = parseName('Juan y María García', { locale: 'es' });
    expect(coupleY.kind).toBe('compound');
    if (coupleY.kind === 'compound') {
      expect(coupleY.connector).toBe('y');
      expect(coupleY.sharedFamily).toBe('García');
      expect(coupleY.members).toMatchObject([
        { given: 'Juan', family: 'García' },
        { given: 'María', family: 'García' },
      ]);
    }

    const coupleE = parseName('Carlos e Isabel López', { locale: 'es' });
    expect(coupleE.kind).toBe('compound');
    if (coupleE.kind === 'compound') {
      expect(coupleE.connector).toBe('e');
      expect(coupleE.sharedFamily).toBe('López');
    }

    const paired = parseName('Sr. y Sra. Carlos García', { locale: 'es' });
    expect(paired.kind).toBe('compound');
    if (paired.kind === 'compound') {
      expect(paired.connector).toBe('y');
      expect(paired.sharedFamily).toBe('García');
      expect(paired.members[0]).toMatchObject({ honorific: 'Sr.', given: 'Carlos', family: 'García' });
      expect(paired.members[1]).toMatchObject({ honorific: 'Sra.', family: 'García' });
    }

    const plural = parseName('Sres. Juan y Carlos García', { locale: 'es' });
    expect(plural.kind).toBe('compound');
    if (plural.kind === 'compound') {
      expect(plural.members).toMatchObject([
        { honorific: 'Sr.', given: 'Juan', family: 'García' },
        { honorific: 'Sr.', given: 'Carlos', family: 'García' },
      ]);
    }

    // Single-person surname conjunction must NOT become a compound
    expect(parseName('Pablo Ruiz y Picasso', { locale: 'es' })).toMatchObject({
      kind: 'person',
      given: 'Pablo',
      family: 'Ruiz y Picasso',
    });
  });

  it('detects Spanish families and organizations', () => {
    expect(parseName('Familia García', { locale: 'es' })).toMatchObject({
      kind: 'family',
      familyWord: 'Familia',
      familyName: 'García',
    });
    expect(parseName('La familia García', { locale: 'es' })).toMatchObject({
      kind: 'family',
      article: 'La',
      familyWord: 'Familia',
      familyName: 'García',
    });
    expect(parseName('Los García', { locale: 'es' })).toMatchObject({
      kind: 'family',
      article: 'Los',
      familyName: 'García',
    });
    // City names should not be misclassified as Spanish families
    expect(parseName('Los Angeles', { locale: 'es' }).kind).not.toBe('family');

    expect(parseName('Servicios Norte S.L.', { locale: 'es' })).toMatchObject({
      kind: 'organization',
      baseName: 'Servicios Norte',
      legalForm: 'SL',
    });
    expect(parseName('Grupo Modelo S.A. de C.V.', { locale: 'es-MX' })).toMatchObject({
      kind: 'organization',
      baseName: 'Grupo Modelo',
      legalForm: 'SA',
    });
    expect(parseName('Universidad de Salamanca', { locale: 'es' }).kind).toBe('organization');
    expect(parseName('Fundación Telefónica', { locale: 'es' }).kind).toBe('organization');
  });

  it('uses Spanish formatting defaults (y, no Oxford comma) and list locale propagation', () => {
    expect(formatName(['Juan García', 'María López', 'Carlos Ruiz'], { join: 'list', locale: 'es' })).toBe(
      'Juan García, María López y Carlos Ruiz'
    );
    expect(formatName(['Juan García', 'María García'], { join: 'couple', locale: 'es' })).toBe(
      'Juan y María García'
    );

    const list = parseNameList('Gabriel García Márquez <gabo@example.com>; Sra. Elena Torres', { locale: 'es' });
    expect(list).toHaveLength(2);
    expect(list[0].display).toMatchObject({ kind: 'person', given: 'Gabriel', family: 'García Márquez' });
    expect(list[1].display).toMatchObject({ kind: 'person', honorific: 'Sra.', given: 'Elena', family: 'Torres' });
  });
});
