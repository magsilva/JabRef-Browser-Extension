/**
 * Links imported journal articles to an existing journal entry in JabRef.
 *
 * If the current JabRef library holds an entry describing the journal of an article, the article
 * refers to it with `crossref` and omits the fields it inherits from there.
 */

import { ABBREVIATED_NAME, publisherPattern, similarJournalNames } from "./journalNames.js";

const LOOKUP_TIMEOUT_MS = 3000;

// Entry types that may describe a journal, most preferred first
const JOURNAL_ENTRY_TYPES = ["journal", "misc"];

// Reported by JabRef for entries without citation key
const UNSET_CITATION_KEY = "{NONE}";

const HAS_JOURNAL_NAME = '(journal != "" OR journaltitle != "")';

function quote(value) {
  return `"${value.replaceAll('"', '\\"')}"`;
}

function anyOf(conditions) {
  return `(${conditions.join(" OR ")})`;
}

function normalize(value) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function issnCondition(item) {
  const issns = (item.ISSN ?? "").match(/\b\d{4}-?\d{3}[\dX]\b/gi) ?? [];
  if (!issns.length) return null;

  const spellings = issns.flatMap((issn) => {
    const digits = issn.replace("-", "");
    return [`${digits.slice(0, 4)}-${digits.slice(4)}`, digits];
  });
  return anyOf(
    [...new Set(spellings)].flatMap((issn) => [`issn = ${quote(issn)}`, `e-issn = ${quote(issn)}`]),
  );
}

function nameCondition(name) {
  const value = normalize(name);
  if (!value) return null;
  return anyOf([`journal == ${quote(value)}`, `journaltitle == ${quote(value)}`]);
}

/**
 * Names that differ in the leading publisher, abbreviations, punctuation or accents.
 */
function similarNameCondition(name, publisher, allowAbbreviations) {
  const names = similarJournalNames(name, publisher);
  if (!names) return null;
  return anyOf(
    ["journal", "journaltitle"].flatMap((field) => {
      const conditions = [`${field} =~ ${quote(names.same)}`];
      if (allowAbbreviations) {
        const abbreviated = `${field} =~ ${quote(names.abbreviated)}`;
        conditions.push(
          names.isAbbreviated
            ? abbreviated
            : `(${abbreviated} AND ${field} =~ ${quote(ABBREVIATED_NAME)})`,
        );
      }
      return conditions;
    }),
  );
}

function publisherCondition(publisher) {
  const value = normalize(publisher);
  if (!value) return null;
  const pattern = publisherPattern(value);
  return pattern ? `publisher =~ ${quote(pattern)}` : `publisher == ${quote(value)}`;
}

/**
 * Builds the JabRef search expressions that find candidates for the journal of the given item.
 *
 * @returns {{type: string, criterion: "issn" | "name" | "abbreviation" | "similar", query: string}[]}
 */
export function buildJournalQueries(item) {
  const { publicationTitle, journalAbbreviation, publisher } = item;
  const similar = [
    similarNameCondition(publicationTitle, publisher, true),
    // Several journals may have the same abbreviation. Thus, the full name decides if there is one.
    similarNameCondition(journalAbbreviation, publisher, !normalize(publicationTitle)),
  ].filter(Boolean);
  const criteria = {
    issn: issnCondition(item),
    name: nameCondition(publicationTitle),
    abbreviation: nameCondition(journalAbbreviation),
    similar: similar.length ? anyOf(similar) : null,
  };

  return JOURNAL_ENTRY_TYPES.flatMap((type) => {
    const conditions = [`entrytype == ${quote(type)}`, HAS_JOURNAL_NAME];
    if (type === "misc") {
      // Publications are often stored as misc, too. In contrast to journals, they have an author.
      conditions.push('author = ""');
    }
    return Object.entries(criteria)
      .filter(([, condition]) => condition)
      .map(([criterion, condition]) => ({
        type,
        criterion,
        query: [...conditions, condition].join(" AND "),
      }));
  });
}

/**
 * Runs the queries against all libraries open in JabRef.
 *
 * @returns {Promise<Map<string, Set<string>>[]>} for each query, the ids of the libraries with a match by citation key
 */
async function runQueries(queries, baseUrl, signal) {
  const response = await fetch(`${baseUrl}libraries:query`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ queries }),
    signal,
  });
  if (!response.ok) {
    throw new Error(`JabRef library query failed (${response.status})`);
  }

  const { results } = await response.json();
  return queries.map((_, index) => {
    const librariesByKey = new Map();
    for (const { libraryId, entryId } of results[index].matches) {
      if (entryId === UNSET_CITATION_KEY) continue;
      if (!librariesByKey.has(entryId)) librariesByKey.set(entryId, new Set());
      librariesByKey.get(entryId).add(libraryId);
    }
    return librariesByKey;
  });
}

async function isInCurrentLibrary(key, baseUrl, signal) {
  const response = await fetch(`${baseUrl}libraries/current/entries/${encodeURIComponent(key)}`, {
    headers: { Accept: "text/plain" },
    cache: "no-store",
    signal,
  });
  return response.ok;
}

/** The publisher of the item, which may only be given as part of the journal's name. */
function publisherOf(item) {
  return (
    normalize(item.publisher) || similarJournalNames(item.publicationTitle)?.publisher || undefined
  );
}

/**
 * Checks what the entry with the given citation key provides.
 *
 * JabRef does not tell which of the open libraries is the current one. Thus, if several libraries
 * use the same citation key, a condition has to hold in each of them.
 */
async function describeEntry(key, item, baseUrl, signal) {
  const conditions = {
    journal: HAS_JOURNAL_NAME,
    issn: issnCondition(item),
    publisher: 'publisher != ""',
    place: '(address != "" OR location != "")',
    samePublisher: publisherCondition(publisherOf(item)),
  };
  const names = Object.keys(conditions).filter((name) => conditions[name]);
  const hasKey = `citationkey ==! ${quote(key)}`;
  const [all, ...matches] = await runQueries(
    [hasKey, ...names.map((name) => `${hasKey} AND ${conditions[name]}`)],
    baseUrl,
    signal,
  );

  const libraries = all.get(key) ?? new Set();
  const holds = (matching) =>
    libraries.size > 0 && [...libraries].every((library) => matching.get(key)?.has(library));
  return { libraries, ...Object.fromEntries(names.map((name, i) => [name, holds(matches[i])])) };
}

/**
 * Finds the entry describing the journal of the given item in the current JabRef library.
 *
 * A matching ISSN is sufficient. Otherwise, the name of the journal and, if the item has one, the
 * publisher have to match. Identical names are preferred over similar ones. Nothing is returned if the match is ambiguous.
 *
 * @returns {Promise<{key: string, covered: {issn: boolean, publisher: boolean, place: boolean}} | null>}
 */
export async function findJournalEntry(item, baseUrl, signal) {
  const queries = buildJournalQueries(item);
  if (!queries.length) return null;

  const results = await runQueries(
    queries.map(({ query }) => query),
    baseUrl,
    signal,
  );

  // Collect the candidates by citation key
  const candidates = new Map();
  queries.forEach(({ type, criterion }, index) => {
    for (const [key, libraries] of results[index]) {
      if (!candidates.has(key)) {
        candidates.set(key, { key, types: new Set(), criteria: new Set(), libraries: new Set() });
      }
      const candidate = candidates.get(key);
      candidate.types.add(type);
      candidate.criteria.add(criterion);
      libraries.forEach((library) => candidate.libraries.add(library));
    }
  });

  const usable = [];
  for (const candidate of candidates.values()) {
    if (!(await isInCurrentLibrary(candidate.key, baseUrl, signal))) continue;
    const provides = await describeEntry(candidate.key, item, baseUrl, signal);
    // The key may belong to an unrelated entry in the current library
    const isUnambiguous = [...provides.libraries].every((id) => candidate.libraries.has(id));
    if (provides.journal && isUnambiguous) usable.push({ ...candidate, provides });
  }

  const publisherMatches = ({ provides }) =>
    !normalize(item.publisher) || provides.samePublisher === true;
  const stages = [
    usable.filter(({ criteria }) => criteria.has("issn")),
    usable.filter((entry) => entry.criteria.has("name") && publisherMatches(entry)),
    usable.filter((entry) => entry.criteria.has("abbreviation") && publisherMatches(entry)),
    usable.filter(
      ({ criteria, provides }) =>
        criteria.has("similar") && (!publisherOf(item) || provides.samePublisher === true),
    ),
  ];

  let matches = stages.find((stage) => stage.length) ?? [];
  for (const isPreferred of [
    ({ types }) => types.has(JOURNAL_ENTRY_TYPES[0]),
    ({ criteria }) => criteria.has("name"),
    ({ criteria }) => criteria.has("abbreviation"),
  ]) {
    if (matches.length > 1 && matches.some(isPreferred)) matches = matches.filter(isPreferred);
  }
  if (matches.length !== 1) return null;

  const [{ key, provides }] = matches;
  return {
    key,
    covered: {
      issn: provides.issn === true,
      publisher: provides.publisher,
      place: provides.place,
    },
  };
}

/**
 * Returns a copy of the item without the fields it inherits from its journal entry.
 */
export function withoutInheritedFields(item, covered) {
  const result = { ...item };
  delete result.publicationTitle;
  delete result.journalAbbreviation;
  if (covered.issn) delete result.ISSN;
  if (covered.publisher) delete result.publisher;
  if (covered.place) delete result.place;
  return result;
}

/**
 * Adds the crossref field to a single exported entry, because the export translators cannot write it.
 */
export function addCrossref(bibtex, key) {
  return bibtex.replace(/^\s*@\w+\{[^,\s]*/, (start) => `${start},\n\tcrossref = {${key}}`);
}

/**
 * Exports the items and links journal articles to their journal entry in JabRef, if there is one.
 *
 * Problems during the lookup never prevent the export; the items are then exported completely.
 *
 * @param {(items: object[], mode: string) => Promise<string>} exportItems
 */
export async function exportItemsWithCrossref(items, mode, baseUrl, exportItems) {
  const links = new Map();
  const lookups = new Map();
  try {
    for (const item of items) {
      if (item.itemType !== "journalArticle") continue;
      // Articles of the same journal need only one lookup
      const journal = JSON.stringify([
        item.ISSN,
        item.publicationTitle,
        item.journalAbbreviation,
        item.publisher,
      ]);
      if (!lookups.has(journal)) {
        const signal = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
        lookups.set(journal, await findJournalEntry(item, baseUrl, signal));
      }
      const entry = lookups.get(journal);
      if (entry) links.set(item, entry);
    }
  } catch (error) {
    console.warn("JabRef: Journal lookup failed, exporting without further crossrefs", error);
  }

  if (!links.size) return exportItems(items, mode);

  const entries = [];
  for (const item of items) {
    const link = links.get(item);
    if (link) {
      const bibtex = await exportItems([withoutInheritedFields(item, link.covered)], mode);
      entries.push(addCrossref(bibtex, link.key));
    } else {
      entries.push(await exportItems([item], mode));
    }
  }
  return entries.join("\n");
}
