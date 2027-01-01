/**
 * Finds the imported papers that the current JabRef library already contains.
 */

import { anyOf, findInCurrentLibrary, normalize, quote } from "./jabrefSearch.js";
import { spell, splitWords } from "./journalNames.js";

const LOOKUP_TIMEOUT_MS = 5000;

// JabRef evaluates the patterns using either Java or PostgreSQL, see journalNames.js.
// They treat square brackets within a character class differently, so these are matched separately.
const PUNCTUATION = "[ .,:;&/'’\"“”‘„«»?!()…–—‐‑#+*$%@=<>|~_^{}-]*";
const BRACKET = ".{0,8}";

// Different names of the same entry type, mostly in BibTeX and BibLaTeX
const TYPE_ALIASES = [
  ["inproceedings", "conference"],
  ["techreport", "report"],
  ["phdthesis", "thesis"],
  ["mastersthesis", "thesis"],
  ["online", "electronic", "www"],
];

const NAME_SUFFIX = /^(jr|sr|ii|iii|iv)$/;

/** The DOI without resolver, which importers store in the extra field if the type has no DOI. */
export function doiOf(item) {
  const source = item.DOI || item.extra?.match(/^\s*DOI\s*:(.*)$/im)?.[1];
  return source?.match(/\b10\.\d{4,}[^\s/]*\/\S+/)?.[0].toLowerCase();
}

function doiCondition(item) {
  const doi = doiOf(item);
  if (!doi) return null;
  const pattern = doi.replace(/[^a-z0-9/:;-]/g, (character) => {
    if (/[[\]\\^"]/.test(character)) return ".";
    // May be escaped, e.g. "\_"
    return /[_#%&]/.test(character) ? `[^a-z0-9]?${character}` : `[${character}]`;
  });
  return `doi =~ ${quote(`(^|[^a-z0-9.])${pattern}[^a-z0-9]*$`)}`;
}

/** Matches the same title regardless of case, punctuation, braces and accents. */
function titlePattern(title) {
  const text = normalize(title)
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .normalize("NFC");
  const [start, ...gaps] = text
    .split(/[\p{L}\p{N}\p{M}]+/u)
    .map((gap) => (/[[\]\\]/.test(gap) ? BRACKET : PUNCTUATION));
  const words = text.match(/[\p{L}\p{N}\p{M}]+/gu);
  if (!words) return null;
  return `^${start}${words.map((word, i) => spell(word.toLowerCase()) + gaps[i]).join("")}$`;
}

/**
 * The last word of the author's last name. Sources disagree on which of several names belong to the
 * last name, e.g. "Graciotto Silva, Marco" and "Silva, Marco Graciotto".
 */
function surnameOf({ lastName }) {
  const words = splitWords((lastName ?? "").split(",")[0].normalize("NFC"));
  return words.findLast(({ text }) => !NAME_SUFFIX.test(text))?.text;
}

function authorsCondition({ itemType, creators = [] }) {
  const isEditor = ({ creatorType }) => creatorType === "editor";
  const isAuthor = ({ creatorType }) =>
    !creatorType || creatorType === "author" || creatorType === "programmer";
  const authors = creators.filter(isAuthor);
  const field = authors.length ? "author" : "editor";
  const surnames = (authors.length ? authors : creators.filter(isEditor))
    .map(surnameOf)
    .filter(Boolean);
  if (!surnames.length) return null;

  const [first, ...others] = [...new Set(surnames)].map(
    (surname) => `${field} =~ ${quote(`(^|[^a-z])${spell(surname)}([^a-z]|$)`)}`,
  );
  // Software gets new contributors over time
  if (!others.length || itemType === "computerProgram") return first;
  // The entry in the library may not list all of them
  return `${first} AND ${anyOf([`${field} =~ "and others$"`, `(${others.join(" AND ")})`])}`;
}

function titleCondition(item) {
  const pattern = titlePattern(item.title);
  const authors = authorsCondition(item);
  if (!pattern || !authors) return null;
  return `title =~ ${quote(pattern)} AND ${authors}`;
}

function typeCondition(type) {
  const aliases = TYPE_ALIASES.filter((names) => names.includes(type)).flat();
  return anyOf([...new Set([type, ...aliases])].map((name) => `entrytype == ${quote(name)}`));
}

/**
 * Builds the JabRef search expressions that find entries of the given type for the item, most
 * reliable first.
 *
 * @returns {{criterion: "doi" | "title", query: string}[]}
 */
export function buildDuplicateQueries(item, type) {
  return [
    { criterion: "doi", query: doiCondition(item) },
    { criterion: "title", query: titleCondition(item) },
  ]
    .filter(({ query }) => query)
    .map(({ criterion, query }) => ({ criterion, query: `${typeCondition(type)} AND ${query}` }));
}

/**
 * Finds the items that are already in the current JabRef library, either by DOI or, if there is no
 * entry with that DOI, by title and authors. Only entries of the same type count, so that e.g. an
 * article and its preprint can coexist.
 *
 * Problems during the lookup never prevent the import; the items then count as new.
 *
 * @param {(items: object[]) => Promise<string>} exportItems used to determine the types of the entries
 * @returns {Promise<Map<object, {key: string | undefined, criterion: "doi" | "title"}>>}
 *  the existing entry for each of the duplicates
 */
export async function findDuplicates(items, baseUrl, exportItems) {
  const duplicates = new Map();
  try {
    const searches = [];
    for (const item of items) {
      const type = (await exportItems([item])).match(/@(\w+)\{/)?.[1].toLowerCase();
      if (!type) continue;
      searches.push(...buildDuplicateQueries(item, type).map((search) => ({ item, ...search })));
    }
    if (!searches.length) return duplicates;

    const found = await findInCurrentLibrary(
      searches.map(({ query }) => query),
      baseUrl,
      AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    );
    searches.forEach(({ item, criterion }, index) => {
      if (found[index] && !duplicates.has(item)) {
        duplicates.set(item, { key: found[index].key, criterion });
      }
    });
  } catch (error) {
    console.warn("JabRef: Could not check for duplicates, importing all entries", error);
  }
  return duplicates;
}
