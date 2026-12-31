/**
 * Regular expressions recognising different names of the same conference proceedings.
 *
 * As in journalNames.js, they use only syntax known to both Java and PostgreSQL, no backslashes and
 * no quotes, and are evaluated ignoring case.
 */

import { PUBLISHERS, SEPARATOR, oneOf, spell, splitWords, toWordPattern } from "./journalNames.js";

// Organizations that are named in front of a conference. Special interest groups are recognised, too.
const SPONSORS = [...PUBLISHERS, ["AAAI"], ["USENIX"], ["IFIP"], ["IAPR"], ["CVF"]];
const INTEREST_GROUP = "sig[a-z]+";

// Words in front of the name of a conference that do not belong to it
const LEADING_WORDS = ["in", "proceedings", "proc", "of", "the", "annual"];

// Volumes that are published in addition to the main proceedings
const SEPARATE_VOLUME = "companion|adjunct|workshop|poster|extended abstract|doctoral|tutorial";

const UNITS =
  "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth".split(
    " ",
  );
const TENS = "twent thirt fort fift sixt sevent eight ninet".split(" ");

/** The number in words, e.g. ["twenty", "second"] for 22. */
function ordinalWords(number) {
  if (number < 20) return [UNITS[number - 1]];
  const ten = TENS[Math.floor(number / 10) - 2];
  return number % 10 ? [`${ten}y`, UNITS[(number % 10) - 1]] : [`${ten}ieth`];
}

const ORDINALS = new Map(
  Array.from({ length: 99 }, (_, index) => [ordinalWords(index + 1).join(" "), index + 1]),
);
const ANY_EDITION = `([0-9]+ ?(st|nd|rd|th)|${[...ORDINALS.keys()]
  .map((words) => words.replace(" ", "[ -]"))
  .join("|")})`;

function editionPattern(edition) {
  const words = edition < 100 ? [ordinalWords(edition).join("[ -]")] : [];
  return oneOf([`${edition} ?(st|nd|rd|th)`, ...words]);
}

/** Takes the publisher, edition etc. from the beginning of the words. */
function takeLeadingWords(words) {
  let rest = words;
  let edition;
  const sponsors = [];

  const takeNext = () => {
    const [first, second] = rest;
    if (LEADING_WORDS.includes(first) || /^(19|20)\d\d$/.test(first)) return 1;

    const digits = first.match(/^(\d+)(st|nd|rd|th)?$/);
    if (digits && (digits[2] || /^(st|nd|rd|th)$/.test(second))) {
      edition = Number(digits[1]);
      return digits[2] ? 1 : 2;
    }
    for (const count of [2, 1]) {
      const number = ORDINALS.get(rest.slice(0, count).join(" "));
      if (number) {
        edition = number;
        return count;
      }
    }

    if (new RegExp(`^${INTEREST_GROUP}$`).test(first)) {
      sponsors.push(first);
      return 1;
    }
    for (const names of SPONSORS) {
      for (const name of names) {
        const nameWords = name.toLowerCase().split(" ");
        if (nameWords.every((word, index) => word === rest[index])) {
          sponsors.push(...toWordPattern(names));
          return nameWords.length;
        }
      }
    }
    return 0;
  };

  while (rest.length) {
    const count = takeNext();
    if (!count) break;
    rest = rest.slice(count);
  }
  return { rest, edition, sponsors };
}

const ROMAN_NUMERALS = "i ii iii iv v vi vii viii ix x".split(" ");
const VOLUME = "(?:volume|vol|v|part|pt)\\b\\.?\\s*(\\d+|[ivx]+)";
const VOLUME_AT_END = new RegExp(
  `^(.+?)[\\s.,:;–—-]+(?:${VOLUME}|\\(${VOLUME}(?::[^()]*)?\\))\\.?$`,
  "i",
);

/** The ways to write the number of a volume, e.g. ["2", "ii"]. */
export function volumeSpellings(volume) {
  return [String(volume), ROMAN_NUMERALS[volume - 1]].filter(Boolean);
}

function volumePattern(volume) {
  const number = oneOf(volumeSpellings(volume));
  return `[(]?(volume|vol|v|part|pt)[.]? ?${number}(: [^()]*)?[)]?`;
}

/** Takes the acronym, the year and the number of the volume from the end of the name, e.g. "(Forge 2025)", ", ICSE '25" or "V. 1". */
function takeTrailingAcronym(name) {
  let rest = name;
  let acronym;
  let volume;
  for (;;) {
    const volumeMatch = rest.match(VOLUME_AT_END);
    if (volumeMatch) {
      const number = volumeMatch[2] ?? volumeMatch[3];
      rest = volumeMatch[1];
      volume = Number(number) || ROMAN_NUMERALS.indexOf(number.toLowerCase()) + 1 || undefined;
      continue;
    }
    const match =
      rest.match(/^(.+?)[\s.,:;–—-]*\(([^()]+)\)$/) ??
      // Without parentheses, acronyms are recognised by their capital letters
      rest.match(/^(.+?)[\s.,:;–—-]+((?=\S*[A-Z]\S*[A-Z])[\w/&-]+\s*['’‘]?(?:\d{4}|\d\d))$/) ??
      rest.match(/^(.+?)[\s.,:;–—-]+(?:(?:19|20)\d\d|proceedings)$/i);
    if (!match || new RegExp(SEPARATE_VOLUME, "i").test(match[2] ?? "")) break;
    rest = match[1];
    acronym ??= match[2]?.replace(/[\s-]*['’‘]?(\d{4}|\d\d)$/, "").trim() || undefined;
  }
  return { rest, acronym, volume };
}

function withoutLabel(name) {
  return (name ?? "").trim().replace(/^[\w/&-]+\s*['’‘]\d\d:\s*/, "");
}

/** The number at the end of the name, e.g. 2 for "V. 2" or "Part II". */
export function volumeIn(name) {
  return takeTrailingAcronym(withoutLabel(name)).volume;
}

/** Matches names containing the given number of a volume. */
export function namedVolumePattern(volume) {
  return `[ .,:;–—-]${volumePattern(volume)}([ .,:;–—-]|$)`;
}

/** The years mentioned in the name of the proceedings. */
export function yearsIn(name) {
  return (name ?? "").match(/\b(19|20)\d\d\b/g) ?? [];
}

/**
 * Describes names that denote the same proceedings as the given one.
 *
 * What precedes the name of the conference is optional, i.e., "Proceedings of the", the year, the
 * edition and the organizers. So is the acronym behind it. If the other name contains any of them, it
 * must not contradict the given one. The same applies to the number of the volume, as all volumes may
 * share one entry. Without a number, only the first volume is considered to be the same. As a
 * conference has the same name each year, the year has to be compared as well.
 *
 * @returns {{same: string, other: string | null} | null} names have to match `same`, but not `other`
 */
export function similarProceedingsNames(name, year) {
  const { rest, acronym, volume = 1 } = takeTrailingAcronym(withoutLabel(name));
  const words = splitWords(rest).map(({ text }) => text);
  let { rest: core, edition, sponsors } = takeLeadingWords(words);
  if (core.length < 2) {
    // Too little is left to identify the conference, e.g. "Multimedia" of "ACM Multimedia"
    core = words;
    edition = undefined;
    sponsors = [];
  }
  core = core.filter((word) => word !== "and" && word !== "the");
  if (!core.length) return null;

  const years = [...new Set([year, ...yearsIn(name)].filter(Boolean))];
  const fullYear = oneOf(years.length ? years : ["(19|20)[0-9][0-9]"]);
  const anyYear = `[ -]*['’‘]?${oneOf([
    fullYear,
    ...(years.length ? years.map((value) => value.slice(2)) : ["[0-9][0-9]"]),
  ])}`;
  const [knownAcronym] = acronym ? toWordPattern([acronym]) : [];
  const anyAcronym = knownAcronym || "[a-z0-9][a-z0-9/&-]*";

  const leading = oneOf([
    ...LEADING_WORDS,
    fullYear,
    edition ? editionPattern(edition) : ANY_EDITION,
    ...(sponsors.length ? sponsors : [...SPONSORS.flatMap(toWordPattern), INTEREST_GROUP]),
  ]);
  const trailing = oneOf([
    `[(]${anyAcronym}(${anyYear})?[)]`,
    `${anyAcronym}${anyYear}`,
    ...(knownAcronym ? [knownAcronym] : []),
    fullYear,
    "proceedings",
    volumePattern(volume),
  ]);
  const separator = `${SEPARATOR}((and|the)${SEPARATOR})*`;
  const isSeparateVolume = new RegExp(SEPARATE_VOLUME, "i").test(name);
  return {
    same: `^(${anyAcronym}${anyYear}: )?(${leading}${SEPARATOR})*${core
      .map(spell)
      .join(separator)}([ .,:;–—-]+${trailing})*[.]?$`,
    other: isSeparateVolume ? null : SEPARATE_VOLUME,
  };
}
