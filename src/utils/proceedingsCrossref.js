/**
 * Finds the proceedings of imported conference papers in JabRef.
 */

import { anyOf, findCandidates, issnCondition, normalize, quote } from "./jabrefSearch.js";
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

function similarCondition(field, { same, other }) {
  const condition = `${field} =~ ${quote(same)}`;
  return other ? `(${condition} AND ${field} !=~ ${quote(other)})` : condition;
}

/** Is only fulfilled if the field contains one of the ISBNs, with or without hyphens. */
function isbnCondition(item) {
  const isbns = (item.ISBN ?? "").match(/\b\d(?:-?\d){8}(?:(?:-?\d){3})?-?[\dX]\b/gi) ?? [];
  if (!isbns.length) return null;
  const pattern = isbns.map((isbn) => [...isbn.replaceAll("-", "")].join("-?")).join("|");
  return `isbn =~ ${quote(`(^|[^0-9])(${pattern})([^0-9]|$)`)}`;
}

function sameValueCondition(field, value) {
  const text = normalize(value);
  return text ? `${field} == ${quote(text)}` : null;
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
    const sameYear = yearCondition(year);
    if (similar)
      criteria.similarBooktitle = `${similarCondition("booktitle", similar)} AND ${sameYear}`;
    criteria.title = `title == ${quote(booktitle)} AND ${sameYear}`;
    if (similar) criteria.similarTitle = `${similarCondition("title", similar)} AND ${sameYear}`;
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
    isbn: isbnCondition(item),
    issn: issnCondition(item),
    series: sameValueCondition("series", item.series),
    volume: sameValueCondition("volume", item.volume),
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
 */
export function withoutProceedingsFields(item, covered) {
  const result = { ...item };
  if (covered.booktitle) {
    delete result.proceedingsTitle;
    delete result.publicationTitle;
  }
  if (covered.publisher) delete result.publisher;
  if (covered.place) delete result.place;
  if (covered.isbn) delete result.ISBN;
  if (covered.issn) delete result.ISSN;
  if (covered.series) delete result.series;
  if (covered.volume) delete result.volume;
  if (covered.editor && result.creators) {
    result.creators = result.creators.filter(({ creatorType }) => creatorType !== "editor");
  }
  return result;
}
