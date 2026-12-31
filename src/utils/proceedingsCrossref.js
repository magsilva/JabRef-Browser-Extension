/**
 * Finds the proceedings of imported conference papers in JabRef.
 */

import { anyOf, findCandidates, normalize, quote } from "./jabrefSearch.js";
import {
  namedVolumePattern,
  similarProceedingsNames,
  volumeIn,
  volumeSpellings,
  yearsIn,
} from "./proceedingsNames.js";

const ENTRY_TYPE = "proceedings";

// Fields that are compared to the booktitle of the paper. "booktitle-en" is the English one.
const BOOKTITLE_FIELDS = ["booktitle", "booktitle-en"];

function booktitleOf(item) {
  return normalize(item.proceedingsTitle) || normalize(item.publicationTitle);
}

function yearOf(item) {
  const [year] = yearsIn(item.date);
  return year ?? yearsIn(booktitleOf(item))[0];
}

/** The volume of a paper whose booktitle contains its number, e.g. "V. 1". */
function numberedVolumeOf(item) {
  const volume = volumeIn(booktitleOf(item));
  return volume && (normalize(item.volume) || String(volume));
}

/** Is fulfilled by entries for the volume that the booktitle names, but not by those for all volumes. */
function namedVolumeCondition(item) {
  const volume = volumeIn(booktitleOf(item));
  if (!volume) return null;
  const pattern = quote(namedVolumePattern(volume));
  return anyOf([
    ...volumeSpellings(volume).map((spelling) => `volume == ${quote(spelling)}`),
    ...[...BOOKTITLE_FIELDS, "title"].map((field) => `${field} =~ ${pattern}`),
  ]);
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
  const sameBooktitle = anyOf(BOOKTITLE_FIELDS.map((field) => `${field} == ${quote(booktitle)}`));
  const criteria = {
    // Without a year or edition, conferences use the same booktitle each year
    booktitle:
      year && !/\d/.test(booktitle)
        ? `${sameBooktitle} AND ${anyOf([yearCondition(year), '(year = "" AND date = "")'])}`
        : sameBooktitle,
  };
  if (year) {
    if (similar) {
      criteria.similarBooktitle = anyOf(
        BOOKTITLE_FIELDS.map(
          (field) => `(${similarCondition(field, similar)} AND ${sameYearCondition(field, year)})`,
        ),
      );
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
 * The booktitle of the paper is compared to the booktitle of the proceedings, which may also be given
 * in English as "booktitle-en", and, if there is no such entry, to their title and year. Entries naming
 * the volume of the paper are preferred. Nothing is returned if the match is ambiguous.
 *
 * @param {string} mode the format of the export, "bibtex" or "biblatex"
 * @returns {Promise<{key: string, covered: Record<string, boolean>} | null>}
 */
export async function findProceedingsEntry(item, mode, baseUrl, signal) {
  const queries = buildProceedingsQueries(item);
  if (!queries.length) return null;

  // BibTeX only inherits fields of the same name. BibLaTeX uses the title of the proceedings as
  // booktitle.
  const isBiblatex = mode === "biblatex";
  const volume = numberedVolumeOf(item);
  const provided = {
    booktitle: isBiblatex ? '(title != "" OR booktitle != "")' : 'booktitle != ""',
    publisher: 'publisher != ""',
    editor: 'editor != ""',
    // The paper must not inherit the number of another volume
    volume: volume ? `volume == ${quote(volume)}` : 'volume != ""',
  };
  const conditions = {
    ...provided,
    namedVolume: namedVolumeCondition(item),
    noVolume: 'volume = ""',
  };
  const candidates = await findCandidates(queries, conditions, baseUrl, signal);
  const named = candidates.filter(({ provides }) => provides.namedVolume);
  const preferred = named.length ? named : candidates;
  let matches =
    queries
      .map(({ criterion }) => preferred.filter(({ criteria }) => criteria.has(criterion)))
      .find((stage) => stage.length) ?? [];
  if (volume && matches.length > 1) {
    // The others may be entries of other volumes
    matches = matches.filter(({ provides }) => provides.noVolume);
  }
  if (matches.length !== 1) return null;

  const [{ key, provides }] = matches;
  return {
    key,
    covered: Object.fromEntries(
      Object.keys(provided).map((name) => [name, provides[name] === true]),
    ),
  };
}

/**
 * Returns a copy of the paper without the fields it inherits from its proceedings.
 *
 * ISBN, ISSN, series, address and date describe the proceedings, not the paper. Thus, they are always
 * removed. The citation key has to be assigned before, as it contains the year.
 * The number of the volume moves from the booktitle to its own field.
 */
export function withoutProceedingsFields(item, covered) {
  const result = { ...item };
  delete result.ISBN;
  delete result.ISSN;
  delete result.series;
  delete result.place;
  delete result.date;
  if (covered.booktitle) {
    delete result.proceedingsTitle;
    delete result.publicationTitle;
  }
  if (covered.publisher) delete result.publisher;
  if (covered.volume) {
    delete result.volume;
  } else {
    const volume = numberedVolumeOf(item);
    if (volume) result.volume = volume;
  }
  if (covered.editor && result.creators) {
    result.creators = result.creators.filter(({ creatorType }) => creatorType !== "editor");
  }
  return result;
}
