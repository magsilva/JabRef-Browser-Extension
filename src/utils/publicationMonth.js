// Also matches hosts of library proxies, e.g. onlinelibrary-wiley-com.proxy.example.org
const WILEY = /(^|[.-])onlinelibrary[.-]wiley[.-]com/i;
// These name the issues of other papers
const UNRELATED = "nav, footer, script, style, [role='navigation'], [role='search']";
// "Volume 55, Issue 3", possibly without spaces if the numbers are in elements of their own
const ISSUE = /^volume\s*([^\s,]+?)\s*,\s*(?:issue|number)\s*([^\s,]+)/i;
const MONTH =
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t(?:ember)?|ember|ober)?\b/i;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
// The issue and its date are short lines, unlike a paragraph that mentions them
const MAX_LENGTH = 100;

/**
 * Adds the month of the journal's issue, as shown on the page of an article at Wiley, if its
 * importer only found the year.
 */
export function addMissingMonth(items, doc) {
  if (items?.length !== 1 || !WILEY.test(doc.location?.hostname ?? "")) return;
  const [item] = items;
  const year = item.date?.trim();
  if (item.itemType !== "journalArticle" || !/^\d{4}$/.test(year)) return;
  const month = findIssueMonth(doc, { ...item, year });
  if (month) item.date = `${year}-${String(month).padStart(2, "0")}`;
}

/** Returns the month (1-12) next to the volume and issue of the article, if it is in that year. */
export function findIssueMonth(doc, { volume, issue, year }) {
  for (const element of doc.querySelectorAll("a, div, h2, h3, li, p, span")) {
    const text = getText(element);
    const match = text.length <= MAX_LENGTH && text.match(ISSUE);
    if (!match || element.closest(UNRELATED)) continue;
    if (!isSame(match[1], volume) || !isSame(match[2], issue)) continue;
    const month = parseMonth(text.slice(match[0].length), year) ?? monthAfter(element, year);
    if (month) return month;
  }
}

const getText = (node) => node.textContent.replace(/\s+/g, " ").trim();
const isSame = (shown, imported) => !imported || shown.toLowerCase() === imported.toLowerCase();

/** Returns the month in the next line, where the issue may be wrapped in a link or paragraph. */
function monthAfter(element, year) {
  const issue = getText(element);
  for (let node = element; node && getText(node) === issue; node = node.parentElement) {
    let next = node.nextSibling;
    while (next && (next.nodeType === 8 || !getText(next))) next = next.nextSibling;
    if (next) return parseMonth(firstLine(next), year);
  }
}

/** The next element may also contain the lines after the date, such as the pages. */
function firstLine(node) {
  while (node.children?.length && getText(node).length > MAX_LENGTH) {
    node = [...node.children].find(getText) ?? node.firstChild;
  }
  const text = getText(node);
  return text.length <= MAX_LENGTH ? text : "";
}

/** An issue for several months, such as "January/February 2025", has the first one. */
function parseMonth(text, year) {
  if (!new RegExp(`(?<!\\d)${year}(?!\\d)`).test(text)) return;
  const month = text.match(MONTH)?.[1].toLowerCase();
  return month && MONTHS.indexOf(month) + 1;
}
