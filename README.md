# name-tools

[![npm version](https://img.shields.io/npm/v/name-tools.svg)](https://www.npmjs.com/package/name-tools)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

A lightweight, zero-dependency utility library for parsing, formatting, and manipulating person names. Now with **entity classification** to distinguish between people, organizations, families, and compound names.

**[Interactive Demo](https://bobpritchett.github.io/name-tools/)**

## Features

- **Entity Classification** - Automatically detect if input is a person, organization, family, or compound name
- Parse full names into components (prefix, first, middle, last, suffix, nickname)
- **Single** formatting entry point with presets + options (`formatName`)
- **Gender guessing** from first names using US Social Security Administration birth data (140+ years of statistics)
- Optional smart no-break spacing for UI rendering (NBSP/NNBSP, optional HTML entities output)
- Render lists/couples from arrays of names
- Extract specific parts (first name, last name, nickname)
- **Reversed name support** (e.g., "Smith, John, Jr.")
- **Email recipient list parsing** (`parseNameList` for To/CC lines)
- Comprehensive data sets of common prefixes and suffixes
- Full TypeScript support with type definitions
- Zero dependencies (gender data is tree-shakeable)
- Lightweight and fast

## Installation

```bash
pnpm add name-tools
```

## Quick Start

```javascript
import { parseName, formatName, parseNameList } from "name-tools";

// Parse and classify a name - returns a typed entity
const person = parseName("Dr. William Frederick Richardson Jr.");
console.log(person);
// {
//   kind: 'person',
//   given: 'William',
//   middle: 'Frederick',
//   family: 'Richardson',
//   honorific: 'Dr.',
//   suffix: 'Jr.',
//   meta: { confidence: 1, reasons: ['PERSON_STANDARD_FORMAT'], ... }
// }

// Detect organizations automatically
const org = parseName("Acme Corporation, Inc.");
console.log(org.kind); // 'organization'
console.log(org.legalForm); // 'Inc.'

// Detect compound names (couples)
const couple = parseName("Bob & Mary Smith");
console.log(couple.kind); // 'compound'
console.log(couple.sharedFamily); // 'Smith'

// Format a name (single entry point)
console.log(formatName("Dr. William Frederick Richardson Jr."));
// "William Richardson, Jr."

console.log(
  formatName("Dr. William Frederick Richardson Jr.", { preset: "formalFull" })
);
// "Dr. William Frederick Richardson, Jr."

// Parse email recipient lists (To/CC lines)
const recipients = parseNameList("John Smith <john@example.com>; Jane Doe");
// Returns array of parsed recipients with emails and classified names
```

## API Reference

### Entity Classification

The library classifies input into one of these entity types:

| Kind           | Description                                    | Example                          |
| -------------- | ---------------------------------------------- | -------------------------------- |
| `person`       | Individual human name                          | "Dr. John Smith Jr."             |
| `organization` | Company, institution, trust, foundation        | "Acme Corp, Inc.", "First Bank"  |
| `family`       | Family or household                            | "The Smith Family", "The Smiths" |
| `compound`     | Multiple people in one field                   | "Bob & Mary Smith"               |
| `unknown`      | Could not be classified                        | "@handle", ambiguous input       |
| `rejected`     | Strict mode rejection (not the requested type) | -                                |

### Entity Type Structures

Each entity type has specific fields. All types include a `meta` property with parsing metadata.

#### `PersonName`

| Field       | Type       | Description                                |
| ----------- | ---------- | ------------------------------------------ |
| `kind`      | `'person'` | Entity type discriminator                  |
| `honorific` | `string?`  | Title/honorific (Dr., Mr., etc.)           |
| `given`     | `string?`  | Given/first name                           |
| `middle`    | `string?`  | Middle name(s)                             |
| `family`    | `string?`  | Family/last name                           |
| `suffix`    | `string?`  | Suffix (Jr., PhD, etc.)                    |
| `nickname`  | `string?`  | Nickname                                   |
| `fullGiven` | `string?` | Explicit expanded given name from a name-like annotation |
| `pronouns` | `PronounSet?` | Explicit pronouns from a parenthetical or bracketed annotation |
| `annotations` | `string[]?` | Other notes, retained separately from name parts |
| `particles` | `string[]?`| Surname particles (von, de, etc.)          |
| `reversed`  | `boolean?` | Whether name was in reversed format        |
| `meta`      | `ParseMeta`| Parsing metadata                           |

#### `OrganizationName`

| Field           | Type             | Description                           |
| --------------- | ---------------- | ------------------------------------- |
| `kind`          | `'organization'` | Entity type discriminator             |
| `baseName`      | `string`         | Base name without legal suffix        |
| `legalForm`     | `LegalForm?`     | Detected legal form (Inc, LLC, etc.)  |
| `legalSuffixRaw`| `string?`        | Raw legal suffix as written           |
| `aka`           | `string[]?`      | Alternate names (d/b/a)               |
| `meta`          | `ParseMeta`      | Parsing metadata                      |

#### `FamilyName`

| Field        | Type                          | Description                         |
| ------------ | ----------------------------- | ----------------------------------- |
| `kind`       | `'family'` \| `'household'`   | Entity type discriminator           |
| `article`    | `'The' \| 'La' \| 'Les' \| 'Los'?`  | Leading article if present          |
| `familyName` | `string`                      | Core family/surname                 |
| `style`      | `'familyWord'` \| `'pluralSurname'` | How the family was expressed  |
| `familyWord` | `'Family' \| 'Household' \| 'Famille' \| 'Familia'?` | The word used (if style is familyWord) |
| `meta`       | `ParseMeta`                   | Parsing metadata                    |

#### `CompoundName`

| Field          | Type                              | Description                      |
| -------------- | --------------------------------- | -------------------------------- |
| `kind`         | `'compound'`                      | Entity type discriminator        |
| `connector`    | `'&'` \| `'and'` \| `'+'` \| `'et'` \| `'y'` \| `'e'` \| `'unknown'` | The connector detected |
| `members`      | `(PersonName \| UnknownName)[]`   | Parsed members                   |
| `sharedFamily` | `string?`                         | Shared family name if inferred   |
| `meta`         | `ParseMeta`                       | Parsing metadata                 |

#### `UnknownName`

| Field   | Type        | Description                              |
| ------- | ----------- | ---------------------------------------- |
| `kind`  | `'unknown'` | Entity type discriminator                |
| `text`  | `string`    | Best-effort normalized text              |
| `guess` | `NameKind?` | Best guess at what it might be           |
| `meta`  | `ParseMeta` | Parsing metadata                         |

#### `RejectedName`

| Field        | Type         | Description                              |
| ------------ | ------------ | ---------------------------------------- |
| `kind`       | `'rejected'` | Entity type discriminator                |
| `rejectedAs` | `NameKind`   | What kind it would have been classified as |
| `meta`       | `ParseMeta`  | Parsing metadata                         |

#### `ParseMeta` (included in all entities)

| Field        | Type           | Description                              |
| ------------ | -------------- | ---------------------------------------- |
| `raw`        | `string`       | Exact input string                       |
| `normalized` | `string`       | Normalized string used for parsing       |
| `confidence` | `0` \| `0.25` \| `0.5` \| `0.75` \| `1` | Overall confidence in classification |
| `confidenceDetail` | `{ kind: number; parse: number; format: number }?` | More precise confidence dimensions |
| `reasons`    | `ReasonCode[]` | Reason codes explaining the classification |
| `warnings`   | `string[]?`    | Human-readable warnings                  |
| `warningCodes` | `WarningCode[]?` | Stable machine-readable warning codes |
| `warningDetails` | `ParseWarning[]?` | Structured warning details for review UIs |
| `locale`     | `string?`      | Locale hint (default: "en")              |

---

### Parsing Functions

#### `parseName(input, options?)`

```ts
parseName(input: string, options?: ParseOptions): ParsedNameEntity
```

Parse and classify a name string into a typed entity.

**Parameters:**

| Parameter          | Type     | Description                                  |
| ------------------ | -------- | -------------------------------------------- |
| `input`            | `string` | The name string to parse                     |
| `options.locale`   | `string` | BCP-47 locale hint (`'en'`, `'fr'`, `'es'`, e.g. `'fr-CA'`, `'es-MX'`; default: `'en'`) |
| `options.strictKind` | `'person'` | If set, reject non-person entities        |
| `options.givenNameEvidence` | `GivenNameEvidenceProvider` | Optional first-name evidence hook |
| `options.inputOrder` | `'auto' \| 'given-family' \| 'family-given'` | Order for unpunctuated individual names; default `'auto'` |
| `options.personParts` | `{ given?: string; additionalGiven?: string; family?: string }` | Authoritative core parts; replaces inferred given/middle/family fields |
| `options.validation` | `'none' \| 'warn' \| 'reject'` | Optional check for name text without Unicode letters; default `'none'` |

**Returns:** `ParsedNameEntity` - One of `PersonName`, `OrganizationName`, `FamilyName`, `CompoundName`, `UnknownName`, or `RejectedName`

```javascript
// Person
const person = parseName("Mr. John Robert Smith Jr.");
// { kind: 'person', honorific: 'Mr.', given: 'John', middle: 'Robert', family: 'Smith', suffix: 'Jr.', meta: {...} }

// Organization
const org = parseName("Smith Family Trust");
// { kind: 'organization', baseName: 'Smith Family Trust', legalForm: 'Trust', meta: {...} }

const institution = parseName("Bell Telephone Laboratories");
// { kind: 'organization', baseName: 'Bell Telephone Laboratories', organizationTermRaw: 'Laboratories', meta: {...} }

// Compound name (couple)
const couple = parseName("John and Mary Smith");
// { kind: 'compound', connector: 'and', members: [...], sharedFamily: 'Smith', meta: {...} }

// Reversed format
const reversed = parseName("Smith, John, Jr.");
// { kind: 'person', given: 'John', family: 'Smith', suffix: 'Jr.', reversed: true, meta: {...} }
```

##### Explicit name parts, input order, and validation

Use explicit parts when a compound given name or surname cannot be inferred reliably. At least one non-empty `given` or `family` is required; unspecified core fields are cleared. This option instructs the classifier to interpret the input as a person. Honorifics, suffixes, and annotations remain available.

```javascript
const person = parseName('Dr. María del Carmen García López', {
  personParts: { given: 'María del Carmen', family: 'García López' },
});
formatName(person, { preset: 'firstOnly' }); // 'María del Carmen'

parseName('王 小明', { inputOrder: 'family-given' });
// given: '小明', family: '王'

parseName('12345', { validation: 'warn' });
// kind: 'person', meta.warningCodes: ['INVALID_NAME']
parseName('!!!', { validation: 'reject' });
// kind: 'rejected', rejectedAs: 'person'
```

For unpunctuated family-first input, the first token is the family name and the remaining tokens are given/additional-given names. Use `personParts` for more complex boundaries. Explicit comma order still takes precedence. `inputOrder` applies to individual person names; organization, family, and compound detection retain their existing behavior.

Validation checks only that the core name contains a Unicode letter. It accepts uncased scripts and unusual names; it does not verify identity or prescribe a name alphabet. `strictKind` remains a separate entity-kind check. Name normalization uses NFC, preserving the exact original spelling in `meta.raw`.

##### Optional Given-Name Evidence

For ambiguous global names, raw text cannot always distinguish an additional given name from the first part of a compound family name. `parseName()` can accept an optional evidence provider:

```ts
type GivenNameEvidenceProvider = (
  token: string,
  context: { raw: string; tokens: string[]; index: number }
) => { found: boolean; score?: number; source?: string } | undefined;
```

`undefined` means the provider has no opinion. `{ found: false }` means it checked and did not find the token. This is evidence, not truth: absence from a US first-name database is only a weak review signal for global names.

The parser calls this provider only for tokens whose role is actually ambiguous, such as `Garcia` in `Gabriel Garcia Lopez`. It does not ask for evidence about the given name or the final token that is already being treated as the family-name anchor.

The existing gender databases can be used as tree-shakeable first-name evidence:

```ts
import { createGenderDB, createGivenNameEvidenceProvider } from "name-tools/gender/coverage95";

const db = createGenderDB();
const evidence = createGivenNameEvidenceProvider(db);

const parsed = parseName("Gabriel Garcia Lopez", {
  givenNameEvidence: evidence,
});
```

When evidence is used, inspect `meta.warningCodes`, `meta.confidenceDetail`, `alternatives`, and `givenNameEvidence` before deciding whether human review or an override is needed.

---

#### `parsePersonName(fullName)`

```ts
parsePersonName(fullName: string): ParsedName
```

Parse a name string into legacy `ParsedName` format (for use with `formatName`).

**Parameters:**

| Parameter  | Type     | Description              |
| ---------- | -------- | ------------------------ |
| `fullName` | `string` | The name string to parse |

**Returns:** `ParsedName` with `prefix`, `first`, `middle`, `last`, `suffix`, `nickname` fields

```javascript
const parsed = parsePersonName("Dr. John William Smith Jr.");
// { prefix: 'Dr.', first: 'John', middle: 'William', last: 'Smith', suffix: 'Jr.' }
```

---

#### `parseNameList(input, options?)`

```ts
parseNameList(input: string, options?: ParseListOptions): ParsedRecipient[]
```

Parse email recipient lists (To/CC lines) into individual recipients.

**Parameters:**

| Parameter          | Type     | Description                                  |
| ------------------ | -------- | -------------------------------------------- |
| `input`            | `string` | The recipient list string                    |
| `options.locale`   | `string` | BCP-47 locale hint (`'en'`, `'fr'`, `'es'`, e.g. `'fr-CA'`, `'es-MX'`; default: `'en'`) |
| `options.strictKind` | `'person'` | If set, reject non-person entities        |

**Returns:** `ParsedRecipient[]` - Array of recipients with `raw`, `display`, `email`, and `meta` fields

**Supports:**

- Semicolon separator (Outlook default)
- Comma separator (context-aware, respects reversed names)
- Newline separator
- Email formats: `Name <email>`, `email (Name)`, bare emails
- Reversed names: `Smith, John` won't split on the comma
- Straight and smart display-name quotes, including commas inside quotes
- Complete mailbox addresses with apostrophes, plus tags, quoted local parts, and Unicode letters
- `mailto` addresses: query parameters are excluded and percent-encoded address characters are decoded

Malformed quotes or brackets return one review record containing the entire original input in `raw`, no extracted email, and `meta.warningCodes: ['MALFORMED_RECIPIENT']`. `warningDetails` identifies delimiter offsets in the original input. This avoids returning a partial list that silently loses addresses. Unsupported or malformed mailbox syntax returns `INVALID_EMAIL` on the affected recipient and preserves its raw text. A mailbox is never extracted from a substring of an invalid address. As before, extracted email addresses are lowercased; `addressRaw` preserves the source address.

```javascript
const recipients = parseNameList(
  "John Smith <john@example.com>; Jane Doe <jane@example.com>, Bob"
);
// [
//   { raw: 'John Smith <john@example.com>', display: { kind: 'person', ... }, email: 'john@example.com', meta: {...} },
//   { raw: 'Jane Doe <jane@example.com>', display: { kind: 'person', ... }, email: 'jane@example.com', meta: {...} },
//   { raw: 'Bob', display: { kind: 'person', given: 'Bob', ... }, meta: {...} }
// ]
```

---

#### `getFirstName(fullName)`

```ts
getFirstName(fullName: string): string | undefined
```

Extract just the first/given name from a full name string.

**Parameters:**

| Parameter  | Type     | Description              |
| ---------- | -------- | ------------------------ |
| `fullName` | `string` | The full name to extract from |

**Returns:** `string | undefined` - The first name, or `undefined` if not found

```javascript
getFirstName("William Frederick Richardson"); // "William"
getFirstName("Dr. John Smith Jr."); // "John"
```

---

#### `getLastName(fullName)`

```ts
getLastName(fullName: string): string | undefined
```

Extract just the last/family name from a full name string.

**Parameters:**

| Parameter  | Type     | Description              |
| ---------- | -------- | ------------------------ |
| `fullName` | `string` | The full name to extract from |

**Returns:** `string | undefined` - The last name, or `undefined` if not found

```javascript
getLastName("William Frederick Richardson"); // "Richardson"
getLastName("Dr. John van der Berg Jr."); // "van der Berg"
```

---

#### `getNickname(fullName)`

```ts
getNickname(fullName: string): string | undefined
```

Extract the nickname from a full name string (if present).

**Parameters:**

| Parameter  | Type     | Description              |
| ---------- | -------- | ------------------------ |
| `fullName` | `string` | The full name to extract from |

**Returns:** `string | undefined` - The nickname, or `undefined` if not found

```javascript
getNickname('William "Bill" Smith'); // "Bill"
getNickname("Robert (Bob) Jones"); // "Bob"
```

---

#### `entityToLegacy(entity)`

```ts
entityToLegacy(entity: ParsedNameEntity): ParsedName | null
```

Convert a `ParsedNameEntity` to legacy `ParsedName` format (for use with `formatName`).

**Parameters:**

| Parameter | Type               | Description                |
| --------- | ------------------ | -------------------------- |
| `entity`  | `ParsedNameEntity` | The entity to convert      |

**Returns:** `ParsedName | null` - Legacy format, or `null` if not a person

```javascript
const entity = parseName("Dr. John Smith Jr.");
const legacy = entityToLegacy(entity);
// { prefix: 'Dr.', first: 'John', last: 'Smith', suffix: 'Jr.' }
```

---

### Type Guards

Type guard functions for TypeScript type narrowing:

| Function           | Returns `true` when                |
| ------------------ | ---------------------------------- |
| `isPerson(entity)` | `entity.kind === 'person'`         |
| `isOrganization(entity)` | `entity.kind === 'organization'` |
| `isFamily(entity)` | `entity.kind === 'family' \|\| entity.kind === 'household'` |
| `isCompound(entity)` | `entity.kind === 'compound'`     |
| `isUnknown(entity)` | `entity.kind === 'unknown'`       |
| `isRejected(entity)` | `entity.kind === 'rejected'`     |

```typescript
import { parseName, isPerson, isOrganization } from "name-tools";

const entity = parseName(input);

if (isPerson(entity)) {
  // TypeScript knows: entity is PersonName
  console.log(entity.given, entity.family);
} else if (isOrganization(entity)) {
  // TypeScript knows: entity is OrganizationName
  console.log(entity.baseName, entity.legalForm);
}
```

---

### Formatting Functions

#### `formatName(input, options?)`

```ts
formatName(
  input: string | ParsedName | ParsedNameEntity | Array<string | ParsedName | ParsedNameEntity>,
  options?: NameFormatOptions
): string
```

Format a name (or array of names) according to a preset or custom options.

String inputs retain the legacy compact-display policy for ambiguous middle names;
passing a `PersonName` from `parseName()` preserves tokens flagged as potentially
part of the surname. Both paths normalize the display name and share annotation
and affix extraction. Use a parsed entity when you need to retain ambiguity or
apply optional given-name evidence.

With `output: 'html'`, the complete rendered text is escaped, including affix
tokens, family particles, and custom conjunctions. `noBreak: 'all'` applies to
every space, including internal surname spaces and list separators, with any
typography setting. Couple compression preserves individual suffixes and falls
back to complete names when sharing would lose information.

**Parameters:**

| Parameter | Type | Description |
| --------- | ---- | ----------- |
| `input` | `string \| ParsedName \| Array` | Name(s) to format |
| `options` | `NameFormatOptions` | Formatting options (see below) |

**Returns:** `string` - The formatted name

**Key Options:**

| Option          | Type                                      | Default         | Description                              |
| --------------- | ----------------------------------------- | --------------- | ---------------------------------------- |
| `preset`        | `NamePreset`                              | `'display'`     | Preset format (see Preset Matrix below)  |
| `locale`        | `string \| string[]`                      | `'en'`          | Locale for conjunctions, Oxford comma, and particle filing (`'en'`, `'fr'`, `'es'`) |
| `output`        | `'text' \| 'html'`                        | `'text'`        | Output format                            |
| `typography`    | `'plain' \| 'ui' \| 'fine'`               | `'plain'`       | Typography level for spacing/punctuation |
| `noBreak`       | `'none' \| 'smart' \| 'all'`              | `'none'`        | Non-breaking space behavior              |
| `join`          | `'none' \| 'list' \| 'couple'`            | `'none'`        | Array rendering mode                     |
| `conjunction`   | `'and' \| '&' \| string`                  | locale default  | Word between last two names (`'and'` / `'et'` / `'y'`) |
| `oxfordComma`   | `boolean`                                 | locale default  | Use Oxford comma (`true` in `en`, `false` in `fr`/`es`) |
| `prefer`        | `'auto' \| 'nickname' \| 'first' \| 'fullGiven'` | `'auto'` | Which given name to prefer               |
| `middle`        | `'full' \| 'initial' \| 'none'`           | varies          | Middle name handling                     |
| `prefix`        | `'include' \| 'omit' \| 'auto'`           | varies          | Honorific handling                       |
| `suffix`        | `'include' \| 'omit' \| 'auto'`           | varies          | Suffix handling                          |
| `order`         | `'given-family' \| 'family-given' \| 'auto'` | `'given-family'` | Name order                            |
| `particleFiling` | `'include' \| 'ignoreLeading'`          | `'include'`     | Particle filing policy for index/sort forms |

```javascript
formatName("Dr. John Franklin Jr.");
// "John Franklin, Jr."

formatName("Dr. John Franklin Jr.", { preset: "alphabetical" });
// "Franklin, John, Jr."

formatName(["John Smith", "Jane Doe"], { join: "list" });
// "John Smith and Jane Doe"
```

#### Preset Matrix (quick pick)

Example input used below:

```javascript
const input = "Dr. William Frederick Richardson Jr.";
```

| preset              | intent                   | defaults (high level)                                     | output example                                                                                                         |
| ------------------- | ------------------------ | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `display` (default) | best UI display name     | prefix omit, middle none, suffix auto, given-family       | `formatName(input)` → `William Richardson, Jr.`                                                                        |
| `indexName`         | generated index heading   | family-given, full ambiguous tokens, suffix auto          | `formatName("Vincent van Gogh", { preset: "indexName" })` → `van Gogh, Vincent`                                        |
| `preferredDisplay`  | nickname + family for UI | prefer nickname, middle none, suffix auto                 | `formatName(input, { preset: "preferredDisplay" })` → `William Richardson, Jr.` _(falls back to first if no nickname)_ |
| `informal`          | given + family           | prefix omit, middle none, suffix omit                     | `formatName(input, { preset: "informal" })` → `William Richardson`                                                     |
| `firstOnly`         | given only               | prefix omit, middle none, suffix omit                     | `formatName(input, { preset: "firstOnly" })` → `William`                                                               |
| `preferredFirst`    | nickname only            | prefer nickname, middle none, suffix omit                 | `formatName(input, { preset: "preferredFirst" })` → `William` _(falls back to first if no nickname)_                   |
| `formalFull`        | full formal name         | prefix include, middle full, suffix include, given-family | `formatName(input, { preset: "formalFull" })` → `Dr. William Frederick Richardson, Jr.`                                |
| `formalShort`       | title + family           | prefix include, middle none, suffix omit                  | `formatName(input, { preset: "formalShort" })` → `Dr. Richardson`                                                      |
| `expandedFull`      | full formal name with full given | prefix include, prefer fullGiven, middle none, suffix include | `formatName('Thomas A. (Thomas Alva) Edison', { preset: "expandedFull" })` → `Thomas Alva Edison`   |
| `alphabetical`      | sortable family-first    | family-given, middle initial, suffix auto                 | `formatName(input, { preset: "alphabetical" })` → `Richardson, William F., Jr.`                                        |
| `library`           | alphabetical with full given | family-given, middle initial, suffix auto, append fullGiven | `formatName('Thomas A. (Thomas Alva) Edison', { preset: "library" })` → `Edison, Thomas A. (Thomas Alva)`      |
| `initialed`         | initials + family        | middle initial, suffix omit                               | `formatName(input, { preset: "initialed" })` → `W. F. Richardson`                                                      |

By default, output strings use normal spaces. To request non-breaking spaces for UI display, pass explicit typography options such as `{ typography: "ui", noBreak: "smart" }`.

`particleFiling` controls only generated index/sort forms. Particles are always preserved in display and formal names.

```javascript
formatName("Vincent van Gogh", { preset: "indexName" });
// "van Gogh, Vincent"

formatName("Vincent van Gogh", {
  preset: "indexName",
  particleFiling: "ignoreLeading",
});
// "Gogh, Vincent van"
```

The `library` preset remains a compatibility preset for alphabetical output with full-given annotations. For deliberate catalog-style filing, use `indexName` with `particleFiling: "ignoreLeading"`.

### Annotations and pronouns

Parenthesized name-like annotations use a heuristic split: expansions of initials or matching given names (such as `Thomas A. (Thomas Alva) Edison` or `Robert (Robert James) Jones`) populate `fullGiven`, whereas distinct parenthesized names (such as `Robert (Bob) Jones` or `William (Bill) Henry Gates III`) populate `nickname`. Recognized pronouns populate `pronouns`, and other notes such as `(billing)` or `(HR/IT)` populate `annotations`. Formatting an expanded name never substitutes a pronoun or note for the given name.

### Locale Support (`en`, `fr`, `es`)

Pass `locale` (accepting BCP-47 tags such as `'fr'`, `'fr-CA'`, `'es'`, `'es-MX'`) to `parseName`, `parseNameList`, and `formatName`:

- **French (`fr`)**: Enables `M.` (`Monsieur`), `Me` (`Maître`), `Pr` (`Professeur`), `M. et Mme`, `MM.`/`Mmes`/`Mlles`, French families (`Famille Dupont`, `La famille Dupont`, `Les Dupont`), French corporate/institution forms (`S.A.R.L.`, `S.A.S.`, `EURL`, `Université de`, `Banque de`), ALL-CAPS surname recognition (`Jean DUPONT`, `DUPONT Jean`), AFNOR particle filing (`Charles de Gaulle` → `Gaulle, Charles de`, while `Pierre Du Pont` → `Du Pont, Pierre`), and default list formatting (`et`, no Oxford comma).
- **Spanish (`es`)**: Resolves `Sr.` as `Señor` (instead of `Sister`), enables `Don`/`Doña`, `Dra.`, `Profa.`, `Arq.`, `Abg.`, `Sr. y Sra.`, `Sres.`/`Sras.`/`Dres.`, Spanish 3-token compound surname defaults (`Gabriel García Márquez` → `family: 'García Márquez'`, with review warnings/alternatives), `y`/`e` couple & surname conjunctions (`Juan y María García`, `Pablo Ruiz y Picasso`), Spanish families (`Familia García`, `Los García`), Spanish/LATAM legal forms (`S.L.`, `S.A. de C.V.`, `S.R.L.`, `Fundación`), and default list formatting (`y`, no Oxford comma).
- **Ambiguous English titles**: Common given-name titles (`Dean`, `Earl`, `Duke`, `Major`, `Justice`, `Prince`, `Bishop`, etc.) act as prefixes only when followed by 2+ name tokens (so `Dean Martin` parses as given + family, while `Dean Robert Smith` extracts `Dean`). Foreign-only abbreviations (`M.`, `K.`, `Pan`, `Don`) are gated by locale so names like `M. Night Shyamalan`, `K. Rowling`, `He Jiankui`, and `Don Draper` parse accurately in English.

```javascript
const person = parseName('Alex Smith (she/they)');
formatName(person, { preset: 'expandedFull' }); // 'Alex Smith'
const pronouns = getPronouns(person);
pronouns.acceptedSets.map(set => set.id); // ['she', 'they']
fillPronounTemplate('{{subject}} signed {{possDet}} name.', pronouns);
// 'she signed her name.'
```

Mixed shorthand (`she/they`, `he/she`) and multiple complete pairs (`she/her/they/them`) retain each accepted set in input order. The ordinary grammatical fields use the first listed set; consumers can select another entry from `acceptedSets` explicitly. Mixed sets produce an unknown gender hint.

`getPronouns` prioritizes an `explicitPronouns` option, then pronouns parsed from the name, then an optional gender lookup, then the default. `getPronounsForEntity` also respects parsed pronouns. Automatic extraction accepts known aliases, supported mixed sets, and fully specified custom sets ending in a reflexive form. Arbitrary short custom specs remain available through an explicit `getPronounSet('foo/bar')` call, so department labels are not automatically treated as pronouns.

Compound names support more than two people and protect connectors within quoted nicknames or annotations. Each member's suffix is retained when requested. The `formalShort` preset falls back to the given name for mononyms such as `Prince`.

### Data Sets & Utilities

#### Data Sets

| Export                  | Type                | Description                                      |
| ----------------------- | ------------------- | ------------------------------------------------ |
| `PARTICLES`             | `readonly string[]` | Surname particles: "von", "van", "de", "la", etc. |
| `MULTI_WORD_PARTICLES`  | `readonly string[]` | Multi-word particles: "de la", "van der", etc.   |
| `COMMON_SURNAMES`       | `readonly string[]` | Compatibility utility list of common surnames    |
| `COMMON_FIRST_NAMES`    | `readonly string[]` | Compatibility utility list of common first names |

The safer parser metadata path does not rely on bundled surname databases to resolve ambiguous global names. Prefer `givenNameEvidence` plus `meta.warningCodes`, `meta.confidenceDetail`, and `alternatives` for review workflows.

#### Utility Functions

```ts
isParticle(str: string): boolean
```

Check if a string is a surname particle (case-insensitive).

```javascript
isParticle("von"); // true
isParticle("Van"); // true
isParticle("Smith"); // false
```

---

```ts
isMultiWordParticle(words: string[]): string | null
```

Check if an array of words starts with a multi-word particle. Returns the matched particle or `null`.

```javascript
isMultiWordParticle(["de", "la", "Cruz"]); // "de la"
isMultiWordParticle(["van", "der", "Berg"]); // "van der"
isMultiWordParticle(["Smith", "Jones"]); // null
```

---

```ts
isCommonSurname(str: string): boolean
```

Check if a string is in the bundled compatibility list of common Spanish/Portuguese/Italian/French surnames (case-insensitive).

```javascript
isCommonSurname("García"); // true
isCommonSurname("Xyzzy"); // false
```

---

```ts
isCommonFirstName(str: string): boolean
```

Check if a string is a common US first name (case-insensitive).

```javascript
isCommonFirstName("John"); // true
isCommonFirstName("Xyzzy"); // false
```

## TypeScript Support

This library is written in TypeScript and includes full type definitions.

```typescript
import {
  parseName,
  formatName,
  parseNameList,
  ParsedNameEntity,
  PersonName,
  OrganizationName,
  CompoundName,
  ParsedRecipient,
  isPerson,
  NameFormatOptions,
} from "name-tools";

// Entity classification with type narrowing
const entity: ParsedNameEntity = parseName("John Franklin Jr.");

if (isPerson(entity)) {
  const person: PersonName = entity;
  console.log(person.given, person.family); // "John", "Franklin"
}

// Formatting
const formatted: string = formatName("John Franklin Jr.", {
  preset: "display",
} satisfies NameFormatOptions);
```

## Use Cases

- User registration and profile systems
- Contact management systems
- Email address generators
- Mailing list formatters
- Name-based sorting and indexing
- Form validation and processing
- Business card and document generation
- CRM data normalization
- Donor/customer record deduplication

## Examples

### Entity Classification

```javascript
import { parseName, isPerson, isOrganization } from "name-tools";

function processEntry(input) {
  const entity = parseName(input);

  switch (entity.kind) {
    case "person":
      return `Hello, ${entity.given}!`;
    case "organization":
      return `Business: ${entity.baseName}`;
    case "family":
      return `The ${entity.familyName} household`;
    case "compound":
      return `${entity.members.length} people`;
    default:
      return input; // unknown/rejected
  }
}

processEntry("Dr. John Smith"); // "Hello, John!"
processEntry("Acme Corp, LLC"); // "Business: Acme Corp, LLC"
processEntry("The Smith Family"); // "The Smith household"
processEntry("Bob & Mary Smith"); // "2 people"
```

### Strict Mode (Person Only)

```javascript
import { parseName } from "name-tools";

// Reject non-person entities
const result = parseName("Acme Corp, Inc.", { strictKind: "person" });
console.log(result.kind); // 'rejected'
console.log(result.rejectedAs); // 'organization'
```

### Building an Email Address

```javascript
import { getFirstName, getLastName } from "name-tools";

function createEmail(fullName, domain) {
  const first = getFirstName(fullName).toLowerCase();
  const last = getLastName(fullName).toLowerCase();
  return `${first}.${last}@${domain}`;
}

createEmail("John Franklin Jr.", "example.com");
// "john.franklin@example.com"
```

### Formatting for Display

```javascript
import { parseName, formatName, isPerson } from "name-tools";

function displayName(fullName) {
  const entity = parseName(fullName);

  if (!isPerson(entity)) {
    return fullName; // Return as-is for non-persons
  }

  // Use a more formal preset for VIPs with titles
  if (entity.honorific) {
    return formatName(fullName, { preset: "formalFull" });
  }

  // Otherwise the default display preset
  return formatName(fullName);
}

displayName("Dr. William Frederick Richardson Jr.");
// "Dr. William Frederick Richardson, Jr."

displayName("William Frederick Richardson Jr.");
// "William Richardson, Jr."
```

### Sorting Names

```javascript
import { formatName } from "name-tools";

const names = ["John Franklin Jr.", "Alice Johnson", "Dr. Charlie Brown"];

const sorted = names
  .map((name) => ({
    original: name,
    sortKey: formatName(name, { preset: "alphabetical" }),
  }))
  .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
  .map((item) => item.original);

// ["Dr. Charlie Brown", "Alice Johnson", "John Franklin Jr."]
```

### Processing Email Recipient Lists

```javascript
import { parseNameList, isPerson } from "name-tools";

const toLine =
  "John Smith <john@example.com>; Jane Doe; sales@company.com; The Smiths";

const recipients = parseNameList(toLine);

for (const r of recipients) {
  if (r.email) {
    console.log(`Email: ${r.email}`);
  }
  if (r.display && isPerson(r.display)) {
    console.log(`Name: ${r.display.given} ${r.display.family}`);
  }
}
```

## Running the Demo Locally & Troubleshooting

### Opening the Demo Page

To test your changes live in the demo page:

1. Build the library and copy the latest code to the demo:
   ```bash
   pnpm run build
   ```
2. Open `docs/index.html` in your browser.

#### CORS Error: "Access to script at ... has been blocked by CORS policy"

Modern browsers block JavaScript modules and some resource loading when opening an HTML file directly from disk (`file://`), due to security (CORS) restrictions. If you see errors like:

```
Access to script at 'file:///C:/.../script.js' from origin 'null' has been blocked by CORS policy
```

**Solution:** Serve the `docs/` folder with a local web server instead of opening the file directly.

##### Quick Start with a Local Server

From your project root, run one of the following:

- Using pnpm (if you have `serve`):
  ```bash
  pnpm dlx serve docs
  ```
- Using npx (npm):
  ```bash
  npx serve docs
  ```
- Using Python (if installed):
  ```bash
  python -m http.server 8000 --directory docs
  ```

Then open your browser to the address shown in the terminal (e.g., http://localhost:3000 or http://localhost:8000).

---

## Development

### Setup

```bash
# Clone the repository
git clone https://github.com/BobPritchett/name-tools.git
cd name-tools

# Install dependencies
pnpm install

# Build the library
pnpm run build

# Run tests
pnpm test

# Development mode (watch for changes)
pnpm run dev
```

### Project Structure

```
name-tools/
├── src/                  # Source code (TypeScript)
│   ├── data/             # Data sets (prefixes, suffixes, legal forms)
│   ├── detectors/        # Entity detection modules
│   │   ├── person.ts     # Person name detection
│   │   ├── organization.ts # Organization detection
│   │   ├── family.ts     # Family/household detection
│   │   └── compound.ts   # Compound name detection
│   ├── gender/           # Gender probability module
│   │   ├── GenderDB.ts   # Binary trie lookup class
│   │   ├── all.ts        # Full dataset entry point
│   │   ├── coverage99.ts # 99% coverage entry point
│   │   ├── coverage95.ts # 95% coverage entry point
│   │   └── data/         # Generated binary data (base64)
│   ├── classifier.ts     # Main classification orchestrator
│   ├── parsers.ts        # Parsing functions
│   ├── formatters.ts     # Formatting functions
│   ├── list-parser.ts    # Recipient list parsing
│   ├── types.ts          # TypeScript type definitions
│   └── index.ts          # Main entry point
├── scripts/              # Build scripts
│   └── build-gender-data.js  # Generates binary trie from SSA data
├── data/                 # SSA source data (yobYYYY.txt files)
├── dist/                 # Compiled output (generated)
├── docs/                 # Demo site (GitHub Pages)
├── tests/                # Unit tests
└── package.json          # Package configuration
```

### Rebuilding Gender Probability Data

The library includes gender probability data derived from US Social Security Administration birth name records. The data is pre-built and included in the source, but you can rebuild it if you need to update or customize it.

#### Step 1: Download SSA Data

1. Go to the [SSA Baby Names page](https://www.ssa.gov/oact/babynames/limits.html)
2. Click **"National data"** to download `names.zip` (~9 MB)
3. Extract the zip file contents into the `data/` folder in this project
4. You should now have files like `data/yob1880.txt`, `data/yob1881.txt`, ..., `data/yob2023.txt`

The zip contains ~145 files covering births from 1880 to present.

#### Step 2: Build the Data

```bash
pnpm build:gender
```

This generates three tree-shakeable data files with different coverage levels:

| File                            | Coverage | Names   | Size    |
| ------------------------------- | -------- | ------- | ------- |
| `src/gender/data/all.ts`        | 100%     | ~83,000 | ~757 KB |
| `src/gender/data/coverage99.ts` | 99%      | ~27,000 | ~257 KB |
| `src/gender/data/coverage95.ts` | 95%      | ~7,000  | ~75 KB  |

#### Configuration

Edit `scripts/build-gender-data.js` to customize:

```javascript
const CONFIG = {
  // Minimum occurrences to include a name (higher = smaller file)
  MIN_OCCURRENCES: 10,

  // Coverage levels to generate
  COVERAGE_LEVELS: {
    all: 1.0, // 100% - all names meeting threshold
    coverage99: 0.99, // 99% of population
    coverage95: 0.95, // 95% of population
  },
};
```

**How the filters interact:**

1. `MIN_OCCURRENCES` is applied **first** to all names - any name with fewer total occurrences across all years is discarded
2. `COVERAGE_LEVELS` then filters the remaining names by cumulative population coverage (sorted by popularity)

So `MIN_OCCURRENCES` affects **all** output files, not just the "all" dataset. Increasing it removes rare names from every coverage level, making all files smaller but potentially missing some valid obscure names.

#### Usage

Import the data size you need - tree-shaking drops the unused ones:

```typescript
// Smallest bundle (~75 KB)
import { createGenderDB } from "name-tools/gender/coverage95";

// Medium bundle (~257 KB)
import { createGenderDB } from "name-tools/gender/coverage99";

// Full dataset (~757 KB)
import { createGenderDB } from "name-tools/gender/all";

const db = createGenderDB();

db.getMaleProbability("John"); // ~0.996 (male)
db.getMaleProbability("Mary"); // ~0.004 (female)
db.getMaleProbability("Chris"); // ~0.7 (leans male)

// Guess gender with 80% confidence threshold (default)
db.guessGender("John"); // 'male' (>80% male probability)
db.guessGender("Mary"); // 'female' (<20% male probability)
db.guessGender("Chris"); // 'unknown' (found, but between 20-80%)
db.guessGender("Alex", 0.6); // custom threshold: 'male' | 'female' | 'unknown'
db.guessGender("Xyzzy"); // null (not found in database)

// Check if a name exists in the database (useful for first-name validation)
db.has("Chris"); // true
db.has("Xyzzy"); // false
```

### Building for NPM and GitHub Pages

This project uses a dual-output setup:

1. **NPM Package**: The `dist/` folder contains the compiled library code

   - Built with `tsup` in both CommonJS and ESM formats
   - Includes TypeScript type definitions

2. **GitHub Pages Demo**: The `docs/` folder contains a static demo site
   - Available at: https://bobpritchett.github.io/name-tools/

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT © 2025-2026 Bob Pritchett

## Author

**Bob Pritchett**

- GitHub: [@BobPritchett](https://github.com/BobPritchett)

## Acknowledgments

Built with:

- [TypeScript](https://www.typescriptlang.org/)
- [tsup](https://github.com/egoist/tsup) - Zero-config TypeScript bundler
- [Vitest](https://vitest.dev/) - Unit testing framework
