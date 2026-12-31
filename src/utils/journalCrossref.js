/**
 * Links imported journal articles to an existing journal entry in JabRef, and conference papers to
 * their proceedings (see proceedingsCrossref.js).
 *
 * If the current JabRef library holds an entry describing the journal of an article, the article
 * refers to it with `crossref` and omits the fields it inherits from there.
 */

import { anyOf, findCandidates, issnCondition, normalize, quote } from "./jabrefSearch.js";
import { ABBREVIATED_NAME, publisherPattern, similarJournalNames } from "./journalNames.js";
import { findProceedingsEntry, withoutProceedingsFields } from "./proceedingsCrossref.js";

const LOOKUP_TIMEOUT_MS = 3000;

// Entry types that may describe a journal, most preferred first
const JOURNAL_ENTRY_TYPES = ["journal", "misc"];

// Fields that are compared to the name of the journal. "journal-en" is its English name.
const NAME_FIELDS = ["journal", "journaltitle", "journal-en"];

// Articles do not inherit "journal-en". Thus, it is not sufficient.
const HAS_JOURNAL_NAME = '(journal != "" OR journaltitle != "")';

function nameCondition(name) {
  const value = normalize(name);
  if (!value) return null;
  return anyOf(NAME_FIELDS.map((field) => `${field} == ${quote(value)}`));
}

/**
 * Names that differ in the leading publisher, abbreviations, punctuation or accents.
 */
function similarNameCondition(name, publisher, allowAbbreviations) {
  const names = similarJournalNames(name, publisher);
  if (!names) return null;
  return anyOf(
    NAME_FIELDS.flatMap((field) => {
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

/** The publisher of the item, which may only be given as part of the journal's name. */
function publisherOf(item) {
  return (
    normalize(item.publisher) || similarJournalNames(item.publicationTitle)?.publisher || undefined
  );
}

/** Conditions telling what an entry provides for the given item. */
function describingConditions(item) {
  return {
    journal: HAS_JOURNAL_NAME,
    issn: issnCondition(item),
    publisher: 'publisher != ""',
    place: '(address != "" OR location != "")',
    samePublisher: publisherCondition(publisherOf(item)),
  };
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

  const candidates = await findCandidates(queries, describingConditions(item), baseUrl, signal);
  const usable = candidates.filter(({ provides }) => provides.journal);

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

// How to link the types of items that are part of another entry
const LINKED_TYPES = {
  journalArticle: {
    find: (item, _mode, baseUrl, signal) => findJournalEntry(item, baseUrl, signal),
    // Articles of the same journal need only one lookup
    parent: (item) => [item.ISSN, item.publicationTitle, item.journalAbbreviation, item.publisher],
    withoutInherited: withoutInheritedFields,
  },
  conferencePaper: {
    find: findProceedingsEntry,
    parent: (item) => [item.proceedingsTitle, item.publicationTitle, item.date, item.volume],
    withoutInherited: withoutProceedingsFields,
  },
};

/**
 * Exports the items and links articles and conference papers to the entry of their journal or
 * proceedings in JabRef, if there is one.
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
      const type = LINKED_TYPES[item.itemType];
      if (!type) continue;
      const parent = JSON.stringify([item.itemType, ...type.parent(item)]);
      if (!lookups.has(parent)) {
        const signal = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
        lookups.set(parent, await type.find(item, mode, baseUrl, signal));
      }
      const entry = lookups.get(parent);
      if (entry) links.set(item, entry);
    }
  } catch (error) {
    console.warn("JabRef: Lookup failed, exporting without further crossrefs", error);
  }

  if (!links.size) return exportItems(items, mode);

  const entries = [];
  for (const item of items) {
    const link = links.get(item);
    if (link) {
      const { withoutInherited } = LINKED_TYPES[item.itemType];
      const bibtex = await exportItems([withoutInherited(item, link.covered)], mode);
      entries.push(addCrossref(bibtex, link.key));
    } else {
      entries.push(await exportItems([item], mode));
    }
  }
  return entries.join("\n");
}
