/**
 * Locale normalization and locale-specific naming/formatting profiles.
 * Primary support for English ('en'), French ('fr'), and Spanish ('es'),
 * with clean fallback to 'en' for unknown locales.
 */

export type SupportedLocale = 'en' | 'fr' | 'es';

export interface LocaleProfile {
  /** Normalized BCP-47 primary language subtag (e.g. 'en', 'fr', 'es', 'de', 'pl', 'el') */
  language: string;
  /** Default list/couple conjunction for formatName */
  conjunction: string;
  /** Default Oxford comma policy for formatName */
  oxfordComma: boolean;
  /** Whether 3-token unpunctuated names default to compound family (given + 2-part family) */
  preferCompoundFamily: boolean;
  /** Whether ALL-CAPS surname tokens (e.g. "Jean DUPONT" / "DUPONT Jean") are prioritized */
  preferUppercaseSurname: boolean;
  /**
   * Particles that are KEPT at the front during `particleFiling: 'ignoreLeading'`
   * (e.g., French AFNOR NF Z 44-001 keeps contracted/article forms Du/Des/Le/La/L').
   */
  retainedFilingParticles?: ReadonlySet<string>;
}

const FRENCH_RETAINED_FILING_PARTICLES = new Set(['du', 'des', 'le', 'la', "l'", 'les']);

const PROFILES: Record<string, LocaleProfile> = {
  en: {
    language: 'en',
    conjunction: 'and',
    oxfordComma: true,
    preferCompoundFamily: false,
    preferUppercaseSurname: false,
  },
  fr: {
    language: 'fr',
    conjunction: 'et',
    oxfordComma: false,
    preferCompoundFamily: false,
    preferUppercaseSurname: true,
    retainedFilingParticles: FRENCH_RETAINED_FILING_PARTICLES,
  },
  es: {
    language: 'es',
    conjunction: 'y',
    oxfordComma: false,
    preferCompoundFamily: true,
    preferUppercaseSurname: false,
  },
};

/**
 * Normalize a BCP-47 locale string or array of locales to its primary lowercase
 * language subtag (e.g., "fr-CA" -> "fr", "es_MX" -> "es", ["fr-FR", "en"] -> "fr").
 */
export function normalizeLocale(locale?: string | string[]): string {
  const first = Array.isArray(locale) ? locale[0] : locale;
  if (!first || typeof first !== 'string') return 'en';
  const cleaned = first.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned) return 'en';
  const primary = cleaned.split('-')[0];
  return primary || 'en';
}

/**
 * Resolve a locale profile for parsing and formatting rules.
 */
export function getLocaleProfile(locale?: string | string[]): LocaleProfile {
  const lang = normalizeLocale(locale);
  if (Object.prototype.hasOwnProperty.call(PROFILES, lang)) {
    return PROFILES[lang];
  }
  return {
    ...PROFILES.en,
    language: lang,
  };
}
