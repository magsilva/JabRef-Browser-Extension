import { ZU, Zotero, text, attr } from "/sandbox.js";
export const ZOTERO_TRANSLATOR_INFO = {
  translatorID: "5a4acf5c-2a8d-4dd5-8b4c-0d2f4a5f0c51",
  label: "SBC Online Library",
  creator: "JabRef",
  target: "^https?://(journals-)?sol\\.sbc\\.org\\.br/(index\\.php/)?[^/]+/article/view/\\d+",
  minVersion: "3.0",
  maxVersion: "",
  priority: 100,
  inRepository: false,
  translatorType: 4,
  browserSupport: "gcsibv",
  lastUpdated: "2026-12-31 20:30:00",
};

/*
 * Reads journal articles and conference papers from the pages of the SBC Online Library (SOL).
 *
 * SOL uses Open Journal Systems, but its metadata is incomplete: "DC.Subject" contains only the last
 * keyword, "DC.Description" starts with the abstract in an arbitrary language, and conference papers
 * have neither keywords nor the name of the software. Thus, abstract and missing keywords are taken
 * from the visible part of the page.
 */

const meta = (doc, name) => ZU.trimInternal(attr(doc, `meta[name="${name}"]`, "content") || "");

const metas = (doc, name) =>
  Array.from(doc.querySelectorAll(`meta[name="${name}"]`), ({ content }) =>
    ZU.trimInternal(content),
  ).filter(Boolean);

// The page showing the PDF has the same address, but no metadata. It is left to other translators.
function detectWeb(doc, _url) {
  if (!meta(doc, "citation_title") || !doc.querySelector(".obj_article_details")) return false;
  if (meta(doc, "citation_conference")) return "conferencePaper";
  return meta(doc, "citation_journal_title") ? "journalArticle" : false;
}

function getPages(doc) {
  const first = meta(doc, "citation_firstpage");
  const last = meta(doc, "citation_lastpage");
  return last && last !== first ? `${first}-${last}` : first;
}

/** The abstract in the language of the paper, without its heading. */
function getAbstract(doc) {
  const section = doc.querySelector(".obj_article_details .item.abstract")?.cloneNode(true);
  section?.querySelector(".label")?.remove();
  return ZU.trimInternal(section?.textContent ?? "");
}

function getKeywords(doc) {
  const keywords = metas(doc, "citation_keywords");
  if (keywords.length) return [...new Set(keywords)];
  return text(doc, ".obj_article_details .item.keywords .value")
    .split(/[,;]/)
    .map((keyword) => ZU.trimInternal(keyword))
    .filter(Boolean);
}

function doWeb(doc, url) {
  const item = new Zotero.Item(detectWeb(doc, url));
  item.title = meta(doc, "citation_title");
  item.creators = metas(doc, "citation_author").map((name) => ZU.cleanAuthor(name, "author"));
  if (item.itemType === "conferencePaper") {
    item.proceedingsTitle = meta(doc, "citation_conference");
  } else {
    item.publicationTitle = meta(doc, "citation_journal_title");
  }
  item.publisher = meta(doc, "citation_publisher");
  item.volume = meta(doc, "citation_volume");
  item.issue = meta(doc, "citation_issue");
  item.pages = getPages(doc);
  item.date = ZU.strToISO(meta(doc, "citation_date"));
  item.DOI = ZU.cleanDOI(meta(doc, "citation_doi"));

  // Proceedings without ISSN have a placeholder
  const issn = meta(doc, "citation_issn");
  if (issn !== "0000-0000") item.ISSN = issn;

  item.abstractNote = getAbstract(doc);
  item.tags = getKeywords(doc);
  item.url = meta(doc, "citation_abstract_html_url") || url;
  item.accessDate = "CURRENT_TIMESTAMP";

  const pdfUrl = meta(doc, "citation_pdf_url");
  if (pdfUrl) {
    item.attachments.push({ title: "Full Text PDF", url: pdfUrl, mimeType: "application/pdf" });
  }
  item.complete();
}

export { detectWeb, doWeb };
