import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { selectAttachments } from "../src/utils/attachments.js";
import { assignCitationKeys } from "../src/utils/citationKey.js";
import { exportItemsWithCrossref } from "../src/utils/journalCrossref.js";
import { setupTranslationContext } from "../src/utils/translationContext.js";
import { BASE_URL, openInJabRef } from "./jabrefMock.mjs";

const resolveUrl = (file) => {
  const relative = file.replace(/^\/?translators\//, "");
  const roots = file === "/sandbox.js" ? ["public"] : ["translators/jabref", "translators/zotero"];
  const candidates = roots.map((root) => path.join(process.cwd(), root, relative));
  return pathToFileURL(candidates.find(existsSync)).href;
};

const metaTags = (tags) =>
  tags.map(([name, content]) => `<meta name="${name}" content="${content}"/>`).join("\n");

// Reduced copies of the pages, which keep their peculiarities
const ARTICLE_URL = "https://journals-sol.sbc.org.br/index.php/rbie/article/view/4619";
const ARTICLE = `<html lang="pt-BR"><head>
  <meta name="generator" content="Open Journal Systems 3.2.1.2">
  ${metaTags([
    ["citation_journal_title", "Revista Brasileira de Informática na Educação"],
    ["citation_journal_abbrev", "RBIE"],
    ["citation_issn", "2317-6121"],
    ["citation_author", "André Menolli"],
    ["citation_author_institution", "State University of Londrina"],
    ["citation_author", "Gustavo Marcelino Dionísio"],
    ["citation_author", "Alan Silva da Paz Floriano"],
    ["citation_author", "Thiago Adriano Coleti"],
    [
      "citation_title",
      "Exploring Feature Reduction for Dropout Predicting in Higher Education in Brazil",
    ],
    ["citation_language", "en"],
    ["citation_date", "2025/04/02"],
    ["citation_volume", "33"],
    ["citation_firstpage", "106"],
    ["citation_lastpage", "129"],
    ["citation_doi", "10.5753/rbie.2025.4619"],
    ["citation_abstract_html_url", ARTICLE_URL],
    ["citation_keywords", "Dropout"],
    ["citation_keywords", "Feature Selection"],
    ["citation_keywords", "Machine Learning"],
    ["citation_keywords", "Higher Education System"],
    [
      "citation_pdf_url",
      "https://journals-sol.sbc.org.br/index.php/rbie/article/download/4619/3166",
    ],
  ])}
  <link rel="schema.DC" href="http://purl.org/dc/elements/1.1/" />
  ${metaTags([
    ["DC.Date.issued", "2025-01-09"],
    ["DC.Description", "Resumen."],
    ["DC.Description", "The abstract."],
    ["DC.Identifier.DOI", "10.5753/rbie.2025.4619"],
    ["DC.Language", "en"],
    ["DC.Rights", "Copyright (c) 2025 "],
    ["DC.Source", "Revista Brasileira de Informática na Educação"],
    ["DC.Subject", "Higher Education System"],
    ["DC.Type", "Text.Serial.Journal"],
  ])}
  </head><body><article class="obj_article_details">
  <section class="item keywords"><h2 class="label">Keywords:</h2>
    <span class="value">Dropout, Feature Selection, Machine Learning, Higher Education System</span></section>
  <section class="item abstract"><h2 class="label">Abstract</h2>
    <p>The
      abstract.</p></section>
  </article></body></html>`;

const PAPER_URL = "https://sol.sbc.org.br/index.php/sbie/article/view/45605";
const PAPER = `<html lang="pt-BR"><head>
  <meta name="generator" content=" ">
  ${metaTags([
    ["citation_conference", "Simpósio Brasileiro de Informática na Educação (SBIE)"],
    ["citation_publisher", "SBC"],
    ["citation_issn", "0000-0000"],
    ["citation_author", "Cássio Barbosa Noronha"],
    ["citation_author", "Jeferson Ferro"],
    ["citation_title", " Pensamento computacional na educação básica"],
    ["citation_date", "2026/10/05"],
    ["citation_firstpage", "57"],
    ["citation_lastpage", "70"],
    ["citation_doi", "10.5753/sbie.2026.26409"],
    ["DC.Creator.PersonalName", ", "],
    ["DC.Description", "Resumo do artigo."],
  ])}
  </head><body><article class="obj_article_details">
  <div class="item abstract"><h3 class="label">Resumo</h3></br>Resumo do artigo.</div>
  <div class="item keywords"><span class="label"><b>Palavras-chave:</b></span>
    <span class="value">Pensamento Computacional, Bibliometria, Educação Básica</span></div>
  </article></body></html>`;

let engine;
beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: { getURL: resolveUrl } });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("document", new JSDOM("").window.document);
  engine = await import("../src/utils/translateEngine.js");
});
afterAll(() => vi.unstubAllGlobals());

const readFiles = async (url) => new Response(await readFile(new URL(url), "utf8"));
beforeEach(() => vi.stubGlobal("fetch", vi.fn(readFiles)));

function open(html, url) {
  const { document } = new JSDOM(html, { url }).window;
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", document.location);
  setupTranslationContext();
  return engine.createTranslateEngine(url);
}

async function importPage(html, url) {
  const { detect, translate } = await open(html, url);
  const translators = await detect();
  expect(translators[0].label).toBe("SBC Online Library");
  const { items } = await translate(document, translators);
  items.forEach((item) => selectAttachments(item, { savePdfs: false, takeSnapshots: false }));
  assignCitationKeys(items);
  return items;
}

const fieldsOf = (bibtex) => bibtex.trim().split("\n").sort();

describe("SBC Online Library", () => {
  const common = [
    "@article{Andre.Menolli-etal:2025,",
    "\ttitle = {Exploring Feature Reduction for Dropout Predicting in Higher Education in {Brazil}},",
    "\tvolume = {33},",
    "\tdoi = {10.5753/rbie.2025.4619},",
    "\tabstract = {The abstract.},",
    "\tauthor = {Menolli, André and Dionísio, Gustavo Marcelino and Floriano, Alan Silva da Paz and Coleti, Thiago Adriano},",
    "\tmonth = apr,",
    "\tyear = {2025},",
    "\tkeywords = {Dropout, Feature Selection, Machine Learning, Higher Education System},",
    "\tpages = {106--129},",
    "}",
  ];

  it("imports articles", async () => {
    const items = await importPage(ARTICLE, ARTICLE_URL);
    expect(items[0].attachments).toMatchObject([
      { url: "https://journals-sol.sbc.org.br/index.php/rbie/article/download/4619/3166" },
    ]);
    expect(fieldsOf(await engine.exportItems(items))).toEqual(
      [
        ...common,
        "\tjournal = {Revista Brasileira de Informática na Educação},",
        "\tissn = {2317-6121},",
      ].sort(),
    );
  });

  it("links articles to their journal", async () => {
    const items = await importPage(ARTICLE, ARTICLE_URL);
    openInJabRef([
      {
        type: "journal",
        key: "journal:sbc:rbie",
        journal: "Revista Brasileira de Informática na Educação",
        issn: "2317-6121",
      },
    ]);
    // The export translators are still read from files
    const jabref = fetch;
    vi.stubGlobal("fetch", (url, options) =>
      url.startsWith("file:") ? readFiles(url) : jabref(url, options),
    );
    const bibtex = await exportItemsWithCrossref(items, "bibtex", BASE_URL, engine.exportItems);
    expect(fieldsOf(bibtex)).toEqual([...common, "\tcrossref = {journal:sbc:rbie},"].sort());
  });

  it("imports conference papers", async () => {
    const items = await importPage(PAPER, PAPER_URL);
    expect(fieldsOf(await engine.exportItems(items))).toEqual(
      [
        "@inproceedings{Cassio.Noronha-Jeferson.Ferro:2026,",
        "\ttitle = {Pensamento computacional na educação básica},",
        "\tbooktitle = {Simpósio Brasileiro de Informática na Educação ({SBIE})},",
        "\tpublisher = {SBC},",
        "\tdoi = {10.5753/sbie.2026.26409},",
        "\tabstract = {Resumo do artigo.},",
        "\tauthor = {Noronha, Cássio Barbosa and Ferro, Jeferson},",
        "\tmonth = oct,",
        "\tyear = {2026},",
        "\tkeywords = {Pensamento Computacional, Bibliometria, Educação Básica},",
        "\tpages = {57--70},",
        "}",
      ].sort(),
    );
  });

  it.each([
    ["the page of the PDF", `<body><iframe></iframe></body>`, `${ARTICLE_URL}/3166`],
    ["other sites", ARTICLE, "https://example.org/index.php/rbie/article/view/4619"],
  ])("leaves %s to other translators", async (_, html, url) => {
    const { detect } = await open(html, url);
    expect((await detect()).map(({ label }) => label)).not.toContain("SBC Online Library");
  });
});
