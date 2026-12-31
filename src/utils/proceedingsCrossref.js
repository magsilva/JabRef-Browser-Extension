/**
 * Finds the proceedings of imported conference papers in JabRef.
 */

import { anyOf, findCandidates, normalize, quote } from "./jabrefSearch.js";
import { similarProceedingsNames, yearsIn } from "./proceedingsNames.js";

const ENTRY_TYPE = "proceedings";

function booktitleOf(item) {
  return normalize(item.proceedingsTitle) || normalize(item.publicationTitle);
}

function yearOf(item) {
  const [year] = yearsIn(item.date);
  return year ?? yearsIn(booktitleOf(item))[0];
}

function yearCondition(year) {
  return anyOf([`year == ${quote(year)}`, `date =~ ${quote(`^${year}`)}`]);
}

/** The year may also be given only as part of the name. */
function sameYearCondition(field, year) {
  return anyOf([
    yearCondition(year),
    `(year = "" AND date = "" AND ${field} =~ ${quote(`(^|[^0-9])${year}([^0-9]|$)`)})`,
  ]);
}

function similarCondition(field, { same, other }) {
  const condition = `${field} =~ ${quote(same)}`;
  return other ? `(${condition} AND ${field} !=~ ${quote(other)})` : condition;
}

/**
 * Builds the JabRef search expressions that find candidates for the proceedings of the given paper,
 * most reliable first.
 *
 * @returns {{type: string, criterion: string, query: string}[]}
 */
export function buildProceedingsQueries(item) {
  const booktitle = booktitleOf(item);
  if (!booktitle) return [];

  const year = yearOf(item);
  const similar = similarProceedingsNames(booktitle, year);
  const sameBooktitle = `booktitle == ${quote(booktitle)}`;
  const criteria = {
    // Without a year or edition, conferences use the same booktitle each year
    booktitle:
      year && !/\d/.test(booktitle)
        ? `${sameBooktitle} AND ${anyOf([yearCondition(year), '(year = "" AND date = "")'])}`
        : sameBooktitle,
  };
  if (year) {
    if (similar) {
      criteria.similarBooktitle = `${similarCondition("booktitle", similar)} AND ${sameYearCondition("booktitle", year)}`;
    }
    criteria.title = `title == ${quote(booktitle)} AND ${sameYearCondition("title", year)}`;
    if (similar) {
      criteria.similarTitle = `${similarCondition("title", similar)} AND ${sameYearCondition("title", year)}`;
    }
  }
  return Object.entries(criteria).map(([criterion, condition]) => ({
    type: ENTRY_TYPE,
    criterion,
    query: `entrytype == ${quote(ENTRY_TYPE)} AND ${condition}`,
  }));
}

/**
 * Finds the entry of the proceedings containing the given paper in the current JabRef library.
 *
 * The booktitle of the paper is compared to the booktitle of the proceedings and, if there is no such
 * entry, to their title and year. Nothing is returned if the match is ambiguous.
 *
 * @param {string} mode the format of the export, "bibtex" or "biblatex"
 * @returns {Promise<{key: string, covered: Record<string, boolean>} | null>}
 */
export async function findProceedingsEntry(item, mode, baseUrl, signal) {
  const queries = buildProceedingsQueries(item);
  if (!queries.length) return null;

  // BibTeX only inherits fields of the same name. BibLaTeX uses the title of the proceedings as
  // booktitle, and treats address as an alias of location.
  const isBiblatex = mode === "biblatex";
  const conditions = {
    booktitle: isBiblatex ? '(title != "" OR booktitle != "")' : 'booktitle != ""',
    publisher: 'publisher != ""',
    place: isBiblatex ? '(address != "" OR location != "")' : 'address != ""',
    editor: 'editor != ""',
    volume: 'volume != ""',
  };
  const candidates = await findCandidates(queries, conditions, baseUrl, signal);
  const matches =
    queries
      .map(({ criterion }) => candidates.filter(({ criteria }) => criteria.has(criterion)))
      .find((stage) => stage.length) ?? [];
  if (matches.length !== 1) return null;

  const [{ key, provides }] = matches;
  return {
    key,
    covered: Object.fromEntries(
      Object.keys(conditions).map((name) => [name, provides[name] === true]),
    ),
  };
}

/**
 * Returns a copy of the paper without the fields it inherits from its proceedings.
 *
 * ISBN, ISSN and series describe the proceedings, not the paper. Thus, they are always removed.
 */
export function withoutProceedingsFields(item, covered) {
  const result = { ...item };
  delete result.ISBN;
  delete result.ISSN;
  delete result.series;
  if (covered.booktitle) {
    delete result.proceedingsTitle;
    delete result.publicationTitle;
  }
  if (covered.publisher) delete result.publisher;
  if (covered.place) delete result.place;
  if (covered.volume) delete result.volume;
  if (covered.editor && result.creators) {
    result.creators = result.creators.filter(({ creatorType }) => creatorType !== "editor");
  }
  return result;
}
