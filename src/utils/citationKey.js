/**
 * Generates citation keys from the names of the authors and the year of publication.
 */

// Letters that Unicode does not decompose into a base letter and an accent
const BASE_LETTERS = {
  ß: "ss",
  æ: "ae",
  Æ: "Ae",
  œ: "oe",
  Œ: "Oe",
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ð: "d",
  Ð: "D",
  þ: "th",
  Þ: "Th",
  ı: "i",
};

/** Removes accents, spaces and all characters that are not allowed in a citation key. */
function clean(name) {
  return name
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}-]/gu, "")
    .replace(/[^\0-\x7F]/g, (letter) => BASE_LETTERS[letter] ?? letter)
    .normalize("NFC");
}

/** The first of the given names, e.g. "Ana" for "Ana Maria" and "J" for "J.K.". */
function firstNameOf({ firstName }) {
  return clean((firstName ?? "").trim().split(/[\s.,]+/)[0]);
}

/** The complete last name without suffixes, e.g. "vanderBerg" for "van der Berg, Jr.". */
function lastNameOf({ lastName }) {
  return clean((lastName ?? "").split(",")[0]);
}

/** The authors or, if there are none (e.g. for proceedings), the editors. */
function authorsOf({ creators = [] }) {
  const named = creators.filter((creator) => lastNameOf(creator));
  // The main creators of some types have another name, e.g. the inventors of a patent
  const isSecondary = /editor|translator|contributor|reviewedAuthor|bookAuthor|commenter/i;
  for (const isAuthor of [
    ({ creatorType }) => !creatorType || creatorType === "author",
    ({ creatorType }) => !isSecondary.test(creatorType),
    ({ creatorType }) => creatorType === "editor",
  ]) {
    const authors = named.filter(isAuthor);
    if (authors.length) return authors;
  }
  return [];
}

/**
 * Returns the citation key of the item, or undefined if its authors or year are unknown.
 *
 * - One author: `FirstName.LastName:Year`
 * - Two authors: `FirstName.LastName:Year` with the first name of the first author and the last
 *   name of the second author
 * - More authors: `FirstName.LastName-etal:Year` with the names of the first author
 */
export function buildCitationKey(item) {
  const authors = authorsOf(item);
  const year = item.date?.match(/(?<!\d)\d{4}(?!\d)/)?.[0];
  if (!authors.length || !year) return undefined;

  const [first, second] = authors;
  const lastName = lastNameOf(authors.length === 2 ? second : first);
  // Organizations have no first name. With two authors, their name still has to be part of the key.
  const firstName = firstNameOf(first) || (authors.length === 2 ? lastNameOf(first) : "");
  const names = [firstName, lastName].filter(Boolean).join(".");
  return `${names}${authors.length > 2 ? "-etal" : ""}:${year}`;
}

/** Returns "a" to "z", followed by "aa", "ab" etc. */
function suffix(index) {
  const letter = String.fromCharCode(97 + (index % 26));
  return index < 26 ? letter : suffix(Math.floor(index / 26) - 1) + letter;
}

/**
 * Sets the citation keys of all items that are imported together. If several of them would get the
 * same key, a letter is appended to all but the first. Items without authors or year are not
 * changed; the export translators choose their key.
 */
export function assignCitationKeys(items) {
  const used = new Set();
  for (const item of items) {
    const base = buildCitationKey(item);
    if (!base) continue;

    let key = base;
    for (let i = 0; used.has(key); i++) key = base + suffix(i);
    used.add(key);
    item.citationKey = key;
    // The export translators would prefer a key given here
    if (item.extra) item.extra = item.extra.replace(/^[ \t]*citation key[ \t]*:.*(\n|$)/gim, "");
  }
}
