// =============================================================================
// ENTITY CLASSIFICATION TYPES
// =============================================================================

/**
 * The kind of entity detected in a name field
 */
export type NameKind =
  | 'person'
  | 'family'
  | 'household'
  | 'compound'
  | 'organization'
  | 'unknown'
  | 'rejected';

/**
 * Confidence level in classification (0 = no confidence, 1 = certain)
 */
export type Confidence = 0 | 0.25 | 0.5 | 0.75 | 1;

/**
 * More precise confidence dimensions. The legacy `meta.confidence` field remains
 * the coarse compatibility score.
 */
export interface ConfidenceDetail {
  /** Confidence that the entity kind is correct */
  kind: number;
  /** Confidence that name parts were assigned correctly */
  parse: number;
  /** Confidence that the requested/generated format is non-lossy */
  format: number;
}

/**
 * Machine-readable reason codes explaining classification decisions
 */
export type ReasonCode =
  | 'ORG_LEGAL_SUFFIX'
  | 'ORG_COMMA_LEGAL'
  | 'ORG_INSTITUTION_PHRASE'
  | 'ORG_TERMINAL_NOUN'
  | 'ORG_DBA'
  | 'ORG_CARE_OF'
  | 'ORG_WEAK_KEYWORD'
  | 'FAMILY_ENDS_WITH_FAMILY'
  | 'FAMILY_STARTS_WITH_THE'
  | 'FAMILY_PLURAL_SURNAME'
  | 'FAMILY_HAS_FAMILY_WORD'
  | 'COMPOUND_CONNECTOR'
  | 'COMPOUND_SHARED_FAMILY'
  | 'COMPOUND_PAIRED_HONORIFIC'
  | 'COMPOUND_PLURAL_HONORIFIC'
  | 'PERSON_STANDARD_FORMAT'
  | 'PERSON_REVERSED_FORMAT'
  | 'PERSON_HAS_HONORIFIC'
  | 'PERSON_HAS_SUFFIX'
  | 'AMBIGUOUS_THE_PLURAL'
  | 'AMBIGUOUS_SHORT_NAME'
  | 'HAS_PUNCTUATION_SIGNALS'
  | 'HAS_PAREN_ANNOTATION'
  | 'HAS_ALLCAPS'
  | 'HAS_EMAIL_OR_HANDLE'
  | 'HAS_ROLE_OR_TITLE';

/**
 * Stable warning codes for parse/format ambiguity.
 */
export type WarningCode =
  | 'AMBIGUOUS_MIDDLE_OR_FAMILY'
  | 'AMBIGUOUS_DOUBLE_SURNAME'
  | 'GIVEN_NAME_EVIDENCE_USED'
  | 'LOSSY_DISPLAY_RISK'
  | 'UNICODE_COMMA_PARSE'
  | 'MALFORMED_RECIPIENT'
  | 'INVALID_EMAIL'
  | 'INVALID_NAME';

/**
 * Structured warning suitable for UI review flows.
 */
export interface ParseWarning {
  code: WarningCode;
  message: string;
  token?: string;
  index?: number;
}

/**
 * Optional first-name evidence hook. `undefined` means no opinion; `{ found:
 * false }` means the provider checked and did not find the token.
 */
export type GivenNameEvidenceProvider = (
  token: string,
  context: { raw: string; tokens: string[]; index: number }
) => GivenNameEvidence | undefined;

export interface GivenNameEvidence {
  found: boolean;
  score?: number;
  source?: string;
}

export interface GivenNameEvidenceMatch extends GivenNameEvidence {
  token: string;
  index: number;
}

/**
 * Metadata about the parsing process
 */
export interface ParseMeta {
  /** Exact input string */
  raw: string;
  /** Normalized string used for parsing */
  normalized: string;
  /** Overall confidence in classification */
  confidence: Confidence;
  /** Detailed confidence scores */
  confidenceDetail?: ConfidenceDetail;
  /** Reason codes explaining the classification */
  reasons: ReasonCode[];
  /** Human-readable warnings */
  warnings?: string[];
  /** Stable machine-readable warning codes */
  warningCodes?: WarningCode[];
  /** Structured warning details */
  warningDetails?: ParseWarning[];
  /** Locale hint (default: "en") */
  locale?: string;
}

/**
 * Base interface for all entity types
 */
export interface BaseEntity {
  kind: NameKind;
  meta: ParseMeta;
}

/**
 * Legal form suffixes for organizations
 */
export type LegalForm =
  | 'Inc'
  | 'Incorporated'
  | 'Corp'
  | 'Corporation'
  | 'LLC'
  | 'LLP'
  | 'LP'
  | 'Ltd'
  | 'Limited'
  | 'PLC'
  | 'GmbH'
  | 'SA'
  | 'SAS'
  | 'SASU'
  | 'SARL'
  | 'EURL'
  | 'SNC'
  | 'SL'
  | 'SAPI'
  | 'SC'
  | 'BV'
  | 'NV'
  | 'AG'
  | 'Oy'
  | 'AB'
  | 'SRL'
  | 'SpA'
  | 'PtyLtd'
  | 'Trust'
  | 'TrustCompany'
  | 'Bank'
  | 'CreditUnion'
  | 'Foundation'
  | 'University'
  | 'Hospital'
  | 'Church'
  | 'Government'
  | 'Nonprofit'
  | 'Company'
  | 'Co'
  | 'UnknownLegalForm';

/**
 * Organization entity (company, institution, trust, etc.)
 */
export interface OrganizationName extends BaseEntity {
  kind: 'organization';
  /** Base name without legal suffix */
  baseName: string;
  /** Detected legal form */
  legalForm?: LegalForm;
  /** Raw legal suffix as written */
  legalSuffixRaw?: string;
  /** Additional qualifiers ("of", "for", etc.) */
  qualifiers?: string[];
  /** Alternate names (d/b/a) */
  aka?: string[];
  /** Terminal organization noun as written, e.g. "Laboratories" */
  organizationTermRaw?: string;
  /** Normalized terminal organization noun key, e.g. "laboratories" */
  organizationTermKind?: string;
}

/**
 * Style of family name
 */
export type FamilyStyle = 'familyWord' | 'pluralSurname';

/**
 * Family or household entity
 */
export interface FamilyName extends BaseEntity {
  kind: 'family' | 'household';
  /** Leading article if present */
  article?: 'The' | 'La' | 'Les' | 'Los';
  /** Core family/surname */
  familyName: string;
  /** How the family was expressed */
  style: FamilyStyle;
  /** The word used (Family, Household, Famille, Familia) */
  familyWord?: 'Family' | 'Household' | 'Famille' | 'Familia';
}

/**
 * Connector used in compound names
 */
export type CompoundConnector = '&' | 'and' | '+' | 'et' | 'y' | 'e' | 'unknown';

/**
 * Compound entity (multiple people in one field)
 */
export interface CompoundName extends BaseEntity {
  kind: 'compound';
  /** The connector detected */
  connector: CompoundConnector;
  /** Parsed members (may be PersonName or UnknownName) */
  members: Array<PersonName | UnknownName>;
  /** Shared family name if inferred */
  sharedFamily?: string;
}

/**
 * Person entity (individual human)
 */
export interface PersonName extends BaseEntity {
  kind: 'person';
  /** Explicit pronouns extracted from an annotation. */
  pronouns?: import('./pronouns/types').PronounSet;
  /** Parenthetical notes that are neither names nor pronouns. */
  annotations?: string[];
  /** Title/honorific (Dr., Mr., etc.) */
  honorific?: string;
  /** Given/first name */
  given?: string;
  /** Full given name if explicitly provided (e.g. from parenthetical: "Thomas A. (Thomas Alva) Edison") */
  fullGiven?: string;
  /** Middle name(s) */
  middle?: string;
  /** Additional given name(s); `middle` remains as a compatibility alias */
  additionalGiven?: string;
  /** Family/last name */
  family?: string;
  /** Family name parts as tokens/segments */
  familyParts?: string[];
  /** Suffix (Jr., PhD, etc.) */
  suffix?: string;
  /** Nickname */
  nickname?: string;
  /** Surname particles (von, de, etc.) */
  particles?: string[];
  /** Whether name was in reversed format */
  reversed?: boolean;
  /** Optional token stream for richer consumers */
  tokens?: NameToken[];
  /** Alternate interpretations for ambiguous names */
  alternatives?: PersonNameAlternative[];
  /** Evidence returned by the optional given-name provider */
  givenNameEvidence?: GivenNameEvidenceMatch[];
}

export interface PersonNameAlternative {
  interpretation: 'given-additional-family' | 'given-compound-family';
  given?: string;
  additionalGiven?: string;
  family?: string;
  confidence: number;
}

/**
 * Unknown entity (could not be classified)
 */
export interface UnknownName extends BaseEntity {
  kind: 'unknown';
  /** Best-effort normalized text */
  text: string;
  /** Best guess at what it might be */
  guess?: Exclude<NameKind, 'unknown' | 'rejected'>;
}

/**
 * Rejected entity (strict mode rejection)
 */
export interface RejectedName extends BaseEntity {
  kind: 'rejected';
  /** What kind it would have been classified as */
  rejectedAs: Exclude<NameKind, 'rejected'>;
}

/**
 * Union of all entity types returned by parseName
 */
export type ParsedNameEntity =
  | PersonName
  | FamilyName
  | CompoundName
  | OrganizationName
  | UnknownName
  | RejectedName;

/**
 * Options for parseName
 */
export interface ParseOptions {
  /** Locale hint (default: "en") */
  locale?: string;
  /** If set, reject non-person entities */
  strictKind?: 'person';
  /** Optional first-name evidence provider */
  givenNameEvidence?: GivenNameEvidenceProvider;
  /** Order of unpunctuated person-name input; auto retains the default heuristics. */
  inputOrder?: 'auto' | 'given-family' | 'family-given';
  /** Authoritative core parts, replacing all inferred given/middle/family fields. */
  personParts?: { given?: string; additionalGiven?: string; family?: string };
  /** Opt-in check for name text without any Unicode letters. Default: none. */
  validation?: 'none' | 'warn' | 'reject';
}

/**
 * Parsed recipient from a list (email To/CC line)
 */
export interface ParsedRecipient {
  /** Original raw string */
  raw: string;
  /** Parsed display name */
  display?: ParsedNameEntity;
  /** Extracted email address */
  email?: string;
  /** Raw address string before normalization */
  addressRaw?: string;
  /** Metadata about parsing */
  meta: {
    confidence: Confidence;
    confidenceDetail?: ConfidenceDetail;
    reasons: ReasonCode[];
    warnings?: string[];
    warningCodes?: WarningCode[];
    warningDetails?: ParseWarning[];
  };
}

/**
 * Options for parseNameList
 */
export interface ParseListOptions extends Omit<ParseOptions, 'personParts'> {
  // Reserved for list-specific options
}

// =============================================================================
// LEGACY TYPES (maintained for compatibility with formatName)
// =============================================================================

/**
 * Represents a person's name broken down into its component parts
 */
export type NameAffixTokenType =
  | 'honorific' // Mr, Mrs, Ms, Dr, Prof, Sir, Dame
  | 'style' // The Hon., His/Her Excellency, The Rt Hon
  | 'religious' // Rev, Fr, Rabbi, Imam, Sr (Sister), Br (Brother)
  | 'military' // Capt, Maj, Col, Gen, Sgt
  | 'judicial' // Judge, Justice
  | 'professional' // Esq, CPA, PE, RN
  | 'education' // PhD, Ph.D., MD, JD, MBA
  | 'generational' // Jr, Sr
  | 'dynasticNumber' // II, III, IV
  | 'postnominalHonor' // OBE, KBE etc (optional)
  | 'other';

export interface NameAffixToken {
  type: NameAffixTokenType;
  value: string; // exact substring as written (post-parsing whitespace/punctuation cleanup)
  normalized?: string; // optional: matching key (normalization layer output)
  entryId?: string; // optional: ID of matched canonical entry (for formatting)
  canonicalShort?: string; // optional: canonical short display form (data-driven)
  canonicalLong?: string; // optional: canonical long display form (data-driven)
  isAbbrev?: boolean;
  requiresCommaBefore?: boolean; // optional hint (US style often uses comma)
}

export type NameTokenType =
  | 'prefix'
  | 'given'
  | 'middle'
  | 'family'
  | 'particle'
  | 'suffix'
  | 'nickname'
  | 'literal';

export interface NameToken {
  type: NameTokenType;
  value: string;
  normalized?: string;
  noBreakAfter?: boolean;
  noBreakBefore?: boolean;
}

export interface ParsedName {
  pronouns?: import('./pronouns/types').PronounSet;
  annotations?: string[];
  prefix?: string;
  first?: string;
  fullGiven?: string;
  middle?: string;
  additionalGiven?: string;
  last?: string;
  suffix?: string;
  nickname?: string;

  // typed affixes (additive; original strings remain display strings)
  prefixTokens?: NameAffixToken[];
  suffixTokens?: NameAffixToken[];

  // family particles (optional)
  familyParts?: string[]; // remaining family name parts excluding particle (recommended minimal)
  familyParticle?: string; // e.g., "van", "de", "de la", "al"
  familyParticleBehavior?: 'attach' | 'separate' | 'localeDefault';
  ambiguousMiddleOrFamily?: boolean;

  // preferred given name (optional; commonly derived from nickname)
  preferredGiven?: string;

  // sort helpers (optional, recommended)
  sort?: {
    key?: string; // normalized key for sorting/dedupe
    display?: string; // e.g., "Smith, John Q."
  };

  // optional full token stream (if supported by consumer)
  tokens?: NameToken[];
}

export type NamePreset =
  | 'display'
  | 'indexName'
  | 'informal'
  | 'formalFull'
  | 'formalShort'
  | 'expandedFull'
  | 'alphabetical'
  | 'library'
  | 'initialed'
  | 'firstOnly'
  | 'preferredFirst'
  | 'preferredDisplay';

export type NameFormatOptions = {
  // High-level preset
  preset?: NamePreset; // default: "display"

  // Locale hint (default: "en"; supports "en", "fr", "es" and BCP-47 tags)
  locale?: string | string[];

  // Output target
  output?: 'text' | 'html'; // default: "text"

  // Typography level (spaces + punctuation micro-rules)
  typography?: 'plain' | 'ui' | 'fine'; // default: "plain"

  // Line-break control
  noBreak?: 'none' | 'smart' | 'all'; // default: "none"

  // Array rendering
  join?: 'none' | 'list' | 'couple'; // default: "none"
  conjunction?: 'and' | '&' | string; // default: "and"
  oxfordComma?: boolean; // default: true

  // Couple/list sharing/compression rules
  shareLastName?: 'auto' | 'never' | 'whenSame'; // default: "whenSame"
  sharePrefix?: 'auto' | 'never' | 'whenSame'; // default: "auto"
  shareSuffix?: 'auto' | 'never' | 'whenSame'; // default: "auto"

  // Explicit overrides for core parts
  prefer?: 'auto' | 'nickname' | 'first' | 'fullGiven'; // default: "auto"
  middle?: 'full' | 'initial' | 'none'; // default varies by preset
  prefix?: 'include' | 'omit' | 'auto'; // default varies by preset
  suffix?: 'include' | 'omit' | 'auto'; // default varies by preset
  order?: 'given-family' | 'family-given' | 'auto'; // default: "given-family"

  // Affix rendering (formatting concern)
  prefixForm?: 'short' | 'long' | 'asInput'; // default: "short"
  suffixForm?: 'short' | 'long' | 'asInput'; // default: "short"
  capitalization?: 'canonical' | 'preserve' | 'lower' | 'upper'; // default: "canonical"
  punctuation?: 'canonical' | 'strip' | 'preserve'; // default: "canonical"
  apostrophes?: 'canonical' | 'ascii' | 'preserve'; // default: "canonical"
  particleFiling?: 'include' | 'ignoreLeading'; // default: "include"
};

