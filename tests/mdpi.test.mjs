import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { setupTranslationContext } from "../src/utils/translationContext.js";

const resolveUrl = (file) => {
  const relative = file.replace(/^\/?translators\//, "");
  const roots = file === "/sandbox.js" ? ["public"] : ["translators/jabref", "translators/zotero"];
  const candidates = roots.map((root) => path.join(process.cwd(), root, relative));
  return pathToFileURL(candidates.find(existsSync)).href;
};

const URL_ = "https://www.mdpi.com/2078-2489/14/1/3";

// Reduced copy of the metadata of an article, with invented authors and abstract
const PAGE = `<html lang="en"><head>
  <title>BIPMIN: A Gamified Framework for Process Modeling Education</title>
  <meta name="title" content="BIPMIN: A Gamified Framework for Process Modeling Education">
  <meta name="description" content="The abstract.">
  <meta name="dc.title" content="BIPMIN: A Gamified Framework for Process Modeling Education">
  <meta name="dc.creator" content="Jane Doe">
  <meta name="dc.creator" content="John Q. Public">
  <meta name="dc.type" content="Article">
  <meta name="dc.source" content="Information 2023, Vol. 14, Page 3">
  <meta name="dc.date" content="2022-12-21">
  <meta name="dc.identifier" content="10.3390/info14010003">
  <meta name="dc.publisher" content="Multidisciplinary Digital Publishing Institute">
  <meta name="dc.language" content="en">
  <meta name="dc.description" content="The abstract.">
  <meta name="dc.subject" content="gamification">
  <meta name="dc.subject" content="process modeling">
  <meta name="prism.issn" content="2078-2489">
  <meta name="prism.publicationName" content="Information">
  <meta name="prism.publicationDate" content="2022-12-21">
  <meta name="prism.volume" content="14">
  <meta name="prism.number" content="1">
  <meta name="prism.startingPage" content="3">
  <meta name="citation_issn" content="2078-2489">
  <meta name="citation_journal_title" content="Information">
  <meta name="citation_publisher" content="Multidisciplinary Digital Publishing Institute">
  <meta name="citation_title" content="BIPMIN: A Gamified Framework for Process Modeling Education">
  <meta name="citation_publication_date" content="2023/1">
  <meta name="citation_online_date" content="2022/12/21">
  <meta name="citation_volume" content="14">
  <meta name="citation_issue" content="1">
  <meta name="citation_firstpage" content="3">
  <meta name="citation_author" content="Doe, Jane">
  <meta name="citation_author" content="Public, John Q.">
  <meta name="citation_doi" content="10.3390/info14010003">
  <meta name="citation_pdf_url" content="${URL_}/pdf">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${URL_}">
  </head><body></body></html>`;

let engine;
beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: { getURL: resolveUrl } });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { window } = new JSDOM("");
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("DOMParser", window.DOMParser);
  engine = await import("../src/utils/translateEngine.js");
  vi.stubGlobal("fetch", async (url) => new Response(await readFile(new URL(url), "utf8")));
  setupTranslationContext();
});
afterAll(() => vi.unstubAllGlobals());

async function importPage(html) {
  const { document } = new JSDOM(html, { url: URL_ }).window;
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", document.location);
  const { detect, translate } = await engine.createTranslateEngine(URL_);
  const translators = await detect();
  expect(translators).toMatchObject([{ label: "MDPI Journals", itemType: "journalArticle" }]);
  return (await translate(document, translators)).items;
}

// MDPI relies on the generic translator for embedded metadata, as many other publishers do
describe("MDPI", () => {
  it("imports articles, whose metadata is read by the RDF translator", async () => {
    const items = await importPage(PAGE);
    expect(items).toMatchObject([
      {
        itemType: "journalArticle",
        title: "BIPMIN: A Gamified Framework for Process Modeling Education",
        publicationTitle: "Information",
        volume: "14",
        issue: "1",
        pages: "3",
        ISSN: "2078-2489",
        DOI: "10.3390/info14010003",
        abstractNote: "The abstract.",
        creators: [
          { firstName: "Jane", lastName: "Doe", creatorType: "author" },
          { firstName: "John Q.", lastName: "Public", creatorType: "author" },
        ],
      },
    ]);
    // The PDF is not checked, since jsdom does not support the XPath expression that looks for it
    expect(await engine.exportItems(items)).toMatch(/\bdoi = \{10\.3390\/info14010003\}/);
  });
});
