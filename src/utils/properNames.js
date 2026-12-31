/**
 * Puts braces around proper names in exported titles, so that BibTeX styles keep their capitals.
 *
 * Acronyms are already protected by the export translators, but including the ending of plurals.
 */

// Names that are also common words (e.g. Go, Scratch, Spring, Oracle) are left out on purpose:
// in a title with capitalized words, they cannot be told apart.
export const DEFAULT_PROPER_NAMES = `
  Ada, Clojure, Cobol, Dart, Elixir, Erlang, Fortran, Groovy, Haskell, Java, Julia, Kotlin, Lisp, Lua, Pascal,
  Perl, Prolog, Python, Ruby, Rust, Scala, Simulink, Smalltalk, Solidity, Swift, Visual Basic, C, C++, C#, F#, R,
  Android, Apache, Arduino, Bitcoin, Chrome, Coq, Debian, Django, Docker, Eclipse, Ethereum, Firefox, Git, Gradle,
  Hadoop, Hugging Face, Jenkins, Jupyter, Kaggle, Kubernetes, Linux, Maven, Minecraft, Moodle, Mozilla, Raspberry Pi,
  Stack Overflow, Ubuntu, Unix, Facebook, Google, Instagram, Microsoft, Microsoft Windows, Reddit, Twitter, Wikipedia,
  Bayes, Bayesian, Boolean, Euclidean, Fourier, Gaussian, Hamiltonian, Hilbert, Kalman, Laplace, Markov,
  Monte Carlo, Newton, Petri, Poisson, Riemann, Turing,
  Africa, America, Antarctica, Asia, Europe, Latin America, North America, South America,
  African, American, Asian, European, Latin American,
  Afghanistan, Algeria, Argentina, Australia, Austria, Bangladesh, Belgium, Bolivia, Brazil, Bulgaria, Cameroon,
  Canada, Chile, China, Colombia, Costa Rica, Croatia, Cuba, Cyprus, Czech Republic, Denmark, Ecuador, Egypt,
  England, Estonia, Ethiopia, Finland, France, Germany, Ghana, Greece, Hong Kong, Hungary, Iceland, India,
  Indonesia, Iran, Iraq, Ireland, Israel, Italy, Japan, Jordan, Kenya, Korea, Latvia, Lebanon, Lithuania,
  Luxembourg, Malaysia, Mexico, Morocco, Mozambique, Nepal, Netherlands, New Zealand, Nigeria, Norway, Pakistan,
  Paraguay, Peru, Philippines, Poland, Portugal, Qatar, Romania, Russia, Saudi Arabia, Scotland, Serbia,
  Singapore, Slovakia, Slovenia, South Africa, South Korea, Spain, Sri Lanka, Sweden, Switzerland, Taiwan,
  Tanzania, Thailand, Tunisia, Turkey, Uganda, Ukraine, United Arab Emirates, United Kingdom, United States,
  Uruguay, Venezuela, Vietnam, Wales, New York, Rio de Janeiro, São Paulo,
  Arabic, Australian, Brazilian, British, Canadian, Chinese, Danish, Dutch, English, Finnish, French, German,
  Greek, Hebrew, Hindi, Indian, Italian, Japanese, Korean, Latin, Mexican, Norwegian, Persian, Portuguese,
  Russian, Spanish, Swedish, Swiss, Turkish, Ukrainian, Vietnamese
`
  .trim()
  .replace(/\s+/g, " ");

/** Splits the names configured by the user, which are separated by commas or line breaks. */
function parseNames(names) {
  return (
    names
      .split(/[,\n]/)
      .map((name) => name.trim())
      .filter(Boolean)
      // Prefer "Latin America" over "Latin"
      .sort((a, b) => b.length - a.length)
  );
}

/** The pattern of a name in LaTeX. Some of its words may be in braces already, e.g. "{GitHub} Copilot". */
function namePattern(name) {
  return name
    .split(/\s+/)
    .map((word) => {
      const latex = word.replace(/[#$%&_]/g, "\\$&");
      const pattern = latex.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
      return `(?:\\{${pattern}\\}|${pattern})`;
    })
    .join(" ");
}

/** Matches known names, braced groups (already protected) and LaTeX commands, other words, and other characters. */
function buildTokenPattern(names) {
  // Without names, this alternative must never match
  const known = parseNames(names).map(namePattern).join("|") || "(?!)";
  return new RegExp(
    [
      // "\&" follows in e.g. "R&D"
      String.raw`(?<name>(?<![\p{L}\p{M}\d]|\\&)(?:${known})(?![\p{L}\p{M}\d]|\\&))`,
      String.raw`(?<skipped>\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|\\[a-zA-Z]+)`,
      String.raw`(?<word>[\p{L}\d][\p{L}\p{M}\d]*)`,
      String.raw`(?<other>[^])`,
    ].join("|"),
    "gu",
  );
}

// Longer words that are usually written in lower case even if the other words are capitalized
const MINOR_WORDS = new Set(
  (
    "about across after against among around before behind below beneath between beyond during from " +
    "inside into like near onto over past since than that through toward towards under until upon " +
    "versus when where while with within without"
  ).split(" "),
);

const startsUpperCase = (word) => /^\p{Lu}/u.test(word);

function tokenize(title, tokenPattern) {
  let isStart = true;
  return Array.from(title.matchAll(tokenPattern), ({ 0: text, groups }) => {
    const token = { text, isName: Boolean(groups.name), isWord: Boolean(groups.word), isStart };
    if (groups.other === undefined) isStart = false;
    else if (/[:.?!\u2013\u2014]/.test(text)) isStart = true;
    return token;
  });
}

/** Whether only the first word and names are capitalized, in contrast to all major words. */
function isSentenceCase(tokens) {
  const words = tokens.filter(
    ({ text, isWord, isStart }) =>
      isWord && !isStart && text.length > 3 && !MINOR_WORDS.has(text.toLowerCase()),
  );
  const capitalized = words.filter(({ text }) => startsUpperCase(text)).length;
  return words.length > 2 * capitalized;
}

/**
 * Protects known names. In titles in sentence case, every other capitalized word is a name, too.
 *
 * @param {string} title The LaTeX source of the title
 * @param {RegExp} tokenPattern
 */
function protectNames(title, tokenPattern) {
  const tokens = tokenize(title, tokenPattern);
  const sentenceCase = isSentenceCase(tokens);
  return tokens
    .map(({ text, isName, isWord, isStart }) => {
      if (isName) return `{${text.replace(/[{}]/g, "")}}`;
      return sentenceCase && isWord && !isStart && startsUpperCase(text) ? `{${text}}` : text;
    })
    .join("");
}

/**
 * Protects the names in all titles of the exported BibTeX or BibLaTeX entries.
 *
 * @param {string} names The known names, separated by commas or line breaks
 */
export function protectNamesInTitles(bibtex, names) {
  const tokenPattern = buildTokenPattern(names);
  return bibtex.replace(
    /^(\t(?:title|shorttitle|booktitle) = \{)(.*)(\},?)$/gm,
    (_, start, title, end) => start + protectNames(title, tokenPattern) + end,
  );
}

/**
 * Moves the plural ending of protected acronyms out of the braces, e.g. "{APIs}" becomes "{API}s".
 *
 * Braces that delimit the value of a field or the argument of a LaTeX command are kept.
 */
export function unprotectPluralEndings(bibtex) {
  return bibtex.replace(
    /(?<!= |[a-zA-Z])\{([\p{L}\d]+(?:S(?=es\})|[\p{Lu}\d](?=s\})))(e?s)\}/gu,
    "{$1}$2",
  );
}
