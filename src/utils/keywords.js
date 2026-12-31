const HEADINGS = "h1, h2, h3, h4, h5, h6, [role='heading'], dt, th, strong, b, span, div, p";
// "Author Tags" is used by the ACM Digital Library
const KEYWORDS_HEADING =
  /^(((author|article|paper)(['’]?s)? )?key ?-?words?( and phrases)?|author tags|palavras[- ]chave|palabras[- ]clave|mots[- ]cl[ée]s|schl(ü|ue)sselw(ö|oe)rter|parole[- ]chiave) ?:?$/i;
// Their keywords are search fields or links that do not belong to the paper
const UNRELATED = "form, nav, footer, [role='navigation'], [role='search']";
const INLINE = /^(a|abbr|b|cite|em|i|mark|small|span|strong|sub|sup)$/i;
const SCHOLARLY_TYPE = /(ScholarlyArticle|Thesis|Book|Chapter|Report)$/;
// Anything longer is a sentence or an abstract
const MAX_LENGTH = 100;

/** Adds the keywords shown on the page of a single publication if its importer found none. */
export function addMissingKeywords(items, doc) {
  if (items?.length !== 1 || items[0].tags?.length) return;
  const keywords = findKeywords(doc);
  if (keywords.length) items[0].tags = keywords.map((tag) => ({ tag }));
}

/** Returns the keywords of the publication that is described by the page. */
export function findKeywords(doc) {
  for (const source of [
    () => fromMeta(doc, "citation_keywords", "citation_keyword"),
    () => fromStructuredData(doc),
    () => fromProperty(doc),
    () => fromSection(doc),
    () => fromMeta(doc, "dc.subject", "dcterms.subject"),
  ]) {
    const keywords = clean(source());
    if (keywords.length) return keywords;
  }
  return [];
}

function clean(keywords) {
  const unique = new Map();
  for (const keyword of keywords) {
    const text = keyword
      .replace(/\s+/g, " ")
      .replace(/^[\s,;·•|]+|[\s,;·•|]+$/g, "")
      .trim();
    if (text && text.length <= MAX_LENGTH && !unique.has(text.toLowerCase())) {
      unique.set(text.toLowerCase(), text);
    }
  }
  return [...unique.values()];
}

function split(text) {
  const separator = [/;/, /[·•|]/, /[,\n]/].find((candidate) => candidate.test(text.trim()));
  return separator ? text.split(separator) : [text];
}

function fromMeta(doc, ...names) {
  const contents = [...doc.querySelectorAll("meta[name][content]")]
    .filter((meta) => names.includes(meta.getAttribute("name").toLowerCase()))
    .map((meta) => meta.getAttribute("content"));
  // With one element for each keyword, commas are part of the keyword
  return contents.length === 1
    ? split(contents[0])
    : contents.flatMap((content) => content.split(";"));
}

function fromStructuredData(doc) {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(script.textContent);
    } catch {
      continue;
    }
    const nodes = [data]
      .flat()
      .flatMap((node) => [node, node?.mainEntity, node?.["@graph"]].flat());
    for (const node of nodes) {
      if (!node?.keywords || ![node["@type"]].flat().some((type) => SCHOLARLY_TYPE.test(type))) {
        continue;
      }
      if (typeof node.keywords === "string") return split(node.keywords);
      return [node.keywords]
        .flat()
        .map((keyword) => (typeof keyword === "string" ? keyword : keyword?.name))
        .filter((keyword) => typeof keyword === "string");
    }
  }
  return [];
}

function fromProperty(doc) {
  const elements = [
    ...doc.querySelectorAll("[property~='keywords'], [itemprop~='keywords']"),
  ].filter((element) => !element.closest(UNRELATED));
  if (elements.length > 1) return elements.map(getText);
  if (!elements.length) return [];
  const [element] = elements;
  if (element.hasAttribute("content")) return split(element.getAttribute("content"));
  // A section with its own heading is handled by `fromSection`
  return hasKeywordsHeading(element) ? [] : fromNodes([element]);
}

const getText = (node) => node.textContent.replace(/\s+/g, " ").trim();
const isHeading = (element) => KEYWORDS_HEADING.test(getText(element));
const hasKeywordsHeading = (element) => [...element.querySelectorAll(HEADINGS)].some(isHeading);

function fromSection(doc) {
  for (const heading of doc.querySelectorAll(HEADINGS)) {
    if (!isHeading(heading) || heading.closest(UNRELATED)) continue;
    const keywords = clean(fromNodes(getNodesAfter(heading)));
    // Other elements may be tabs, followed by a single other tab
    const minimum = heading.matches("span, div, p") ? 2 : 1;
    if (keywords.length >= minimum) return keywords;
  }
  return [];
}

/** Returns the next element with content, or the text following the heading in the same line. */
function getNodesAfter(heading) {
  // The heading may be wrapped, but then its wrappers contain nothing else
  for (let node = heading; node && getText(node) === getText(heading); node = node.parentElement) {
    const nodes = [];
    for (let next = node.nextSibling; next; next = next.nextSibling) {
      const isText = next.nodeType === 3;
      if ((!isText && next.nodeType !== 1) || !getText(next)) continue;
      if (isText || INLINE.test(next.tagName)) {
        nodes.push(next);
      } else {
        return nodes.length ? nodes : [next];
      }
    }
    // The next element is another link or list item, not a list of keywords
    if (nodes.length || node.matches("a, button, li")) return nodes;
  }
  return [];
}

function fromNodes(nodes) {
  for (const selector of ["li", "a"]) {
    const elements = nodes
      .filter((node) => node.nodeType === 1)
      .flatMap((node) => (node.matches(selector) ? [node] : [...node.querySelectorAll(selector)]))
      .filter((element) => !element.querySelector(selector));
    if (elements.length) return elements.map(getText);
  }
  // Without separators, each element is a keyword
  const text = nodes
    .map((node) => node.textContent)
    .join(" ")
    .replace(/\.\s*$/, "");
  if (/[;,·•|]/.test(text)) return split(text);
  const elements = nodes.flatMap((node) => (node.children?.length ? [...node.children] : [node]));
  return elements.map(getText);
}
