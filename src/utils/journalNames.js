/**
 * Regular expressions recognising different spellings of journal names and publishers.
 *
 * They are evaluated by JabRef, using either Java or PostgreSQL, ignoring case. They use only syntax
 * known to both and no backslashes or quotes, which would have to be escaped in search expressions.
 */

// Different names of the same publisher. A publisher also counts as the same if its name contains
// one of these as a whole word, e.g., "Association for Computing Machinery (ACM)" or "Elsevier BV".
export const PUBLISHERS = [
  ["ACM", "Association for Computing Machinery"],
  ["IEEE", "Institute of Electrical and Electronics Engineers"],
  ["SIAM", "Society for Industrial and Applied Mathematics"],
  ["Elsevier"],
  ["Springer"],
  ["Wiley"],
];

// Abbreviations that are no prefix of the word, or that stand for a certain word
const SPECIAL_ABBREVIATIONS = {
  journal: ["j", "jl", "jnl", "jrnl"],
  international: ["int", "intl"],
  national: ["natl"],
  association: ["assn"],
  management: ["mgmt"],
  engineering: ["engrg", "engng"],
  department: ["dept"],
  government: ["govt"],
};

// Common abbreviations that are recognised even without a period, as in "ACM Trans Comput Educ"
const KNOWN_ABBREVIATIONS = new Set([
  ...Object.values(SPECIAL_ABBREVIATIONS).flat(),
  ..."trans proc lett rev res sci comput educ eng technol syst softw inf commun manag".split(" "),
  ..."med biol chem phys mech psychol soc stat environ".split(" "),
]);

// Words that abbreviated names leave out
const SMALL_WORDS = new Set(
  "a an and as at by for from in of on the to with de del des do da dos das der die du e em et für la le les para und y".split(
    " ",
  ),
);

const SEPARATORS = " .,:;&/'’-";
export const SEPARATOR = `[${SEPARATORS}]+`;
const REST_OF_WORD = `[^()${SEPARATORS}]*`;
const ACRONYM = "( ?[(][a-z]+[)])?";

export const oneOf = (alternatives) => `(${[...new Set(alternatives)].join("|")})`;

export function splitWords(name) {
  return Array.from(name.matchAll(/([\p{L}\p{N}]+)(\.?)/gu), ([, word, period]) => {
    const text = word.toLowerCase();
    return { text, isAbbreviated: period !== "" || KNOWN_ABBREVIATIONS.has(text) };
  });
}

/** Allows the letters of the word to be written without their accents. */
export function spell(word) {
  return word.normalize("NFC").replace(/[^a-z0-9]/g, (letter) => {
    const base = letter.normalize("NFD")[0];
    return base === letter ? letter : `[${letter}${base}]`;
  });
}

/** All abbreviations of the word that consist of its first letters and a period. */
function abbreviationsOf(word, minLength) {
  const letters = [...word.normalize("NFC")].map(spell);
  if (letters.length <= minLength) return [];
  const optional = letters
    .slice(minLength, -1)
    .reduceRight((rest, letter) => `(${letter}${rest})?`, "");
  return [`${letters.slice(0, minLength).join("")}${optional}[.]`];
}

function similarWord({ text, isAbbreviated }) {
  const special = Object.entries(SPECIAL_ABBREVIATIONS).find(
    ([word, abbreviations]) => word === text || (isAbbreviated && abbreviations.includes(text)),
  );
  if (special) {
    const [word, abbreviations] = special;
    return oneOf([word, ...abbreviations, ...abbreviationsOf(word, 2)]);
  }
  if (isAbbreviated) {
    return oneOf([`${spell(text)}${REST_OF_WORD}`, ...abbreviationsOf(text, 3)]);
  }
  return oneOf([
    spell(text),
    ...abbreviationsOf(text, 2),
    ...[...KNOWN_ABBREVIATIONS].filter(
      (abbreviation) => abbreviation.length > 1 && text.startsWith(abbreviation),
    ),
  ]);
}

export function toWordPattern(names) {
  return names.map((name) =>
    splitWords(name)
      .map(({ text }) => spell(text))
      .join(SEPARATOR),
  );
}

function findPublisher(name) {
  const words = ` ${splitWords(name ?? "")
    .map(({ text }) => text)
    .join(" ")} `;
  return PUBLISHERS.find((names) =>
    names.some((alias) => words.includes(` ${alias.toLowerCase()} `)),
  );
}

/** Matches all spellings of the publisher. */
export function publisherPattern(publisher) {
  const names = findPublisher(publisher);
  if (names) return `(^|[^a-z])${oneOf(toWordPattern(names))}([^a-z]|$)`;
  const [pattern] = toWordPattern([publisher]);
  return pattern ? `^${pattern}[.]?$` : null;
}

/**
 * Describes names that denote the same journal as the given one.
 *
 * The name of the publisher in front is optional, i.e., "ACM Transactions on Computing Education" is
 * the same as "Transactions on Computing Education". As such names are not unique, the publisher has
 * to be compared as well; it is returned if the item does not specify it.
 *
 * @returns {{same: string, abbreviated: string, isAbbreviated: boolean, publisher: string | undefined} | null}
 *  `same` matches the name itself. `abbreviated` matches names with the same words, each of which may be
 *  abbreviated; it ignores small words, and thus applies only if one of both names is abbreviated.
 */
export function similarJournalNames(name, publisher) {
  let words = splitWords((name ?? "").replace(/\s*\([A-Z]+\)\s*$/, ""));
  if (words[0]?.text === "the") words = words.slice(1);

  const publisherNames = findPublisher(publisher) ?? (publisher ? null : findPublisher(name));
  let prefix = "";
  if (publisherNames) {
    for (const alias of publisherNames) {
      const aliasWords = alias.toLowerCase().split(" ");
      if (
        words.length > aliasWords.length &&
        aliasWords.every((word, index) => word === words[index].text)
      ) {
        words = words.slice(aliasWords.length);
        break;
      }
    }
    prefix = `(${oneOf(toWordPattern(publisherNames))}${SEPARATOR})?`;
  }

  const significantWords = words.filter(({ text }) => !SMALL_WORDS.has(text));
  if (!significantWords.length) return null;

  const start = `^(the )?${prefix}`;
  const end = `[.]?${ACRONYM}$`;
  const smallWords = `(${oneOf([...SMALL_WORDS].map(spell))}${SEPARATOR})*`;
  // "&" is a separator, thus "and" has to be optional
  const same = words
    .filter(({ text }) => text !== "and")
    .map(({ text }) => spell(text))
    .join(`${SEPARATOR}(and${SEPARATOR})?`);
  return {
    same: `${start}${same}${end}`,
    abbreviated: `${start}${smallWords}${significantWords
      .map(similarWord)
      .join(`${SEPARATOR}${smallWords}`)}${end}`,
    isAbbreviated: words.some(({ isAbbreviated }) => isAbbreviated),
    publisher: publisher || !publisherNames ? undefined : publisherNames[0],
  };
}

/** Matches names containing an abbreviated word. */
export const ABBREVIATED_NAME = `[.]|(^| )${oneOf(KNOWN_ABBREVIATIONS)}( |$)`;
