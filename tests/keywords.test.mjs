import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { addMissingKeywords, findKeywords } from "../src/utils/keywords.js";
import { setupTranslationContext } from "../src/utils/translationContext.js";

const parse = (html, url = "https://example.org/") => new JSDOM(html, { url }).window.document;
const ld = (data) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe("findKeywords", () => {
  it.each([
    [
      "one meta element",
      `<meta name="citation_keywords" content="Games; Web, mobile; games">`,
      ["Games", "Web, mobile"],
    ],
    [
      "commas in one meta element",
      `<meta name="Citation_Keywords" content="Games, Web">`,
      ["Games", "Web"],
    ],
    [
      "several meta elements",
      `<meta name="citation_keywords" content="Games"><meta name="citation_keywords" content="Web, mobile">`,
      ["Games", "Web, mobile"],
    ],
    ["Dublin Core", `<meta name="dc.Subject" content="Games; Web">`, ["Games", "Web"]],
    ["JSON-LD", ld({ "@type": "ScholarlyArticle", keywords: "Games, Web" }), ["Games", "Web"]],
    [
      "a JSON-LD graph",
      ld({ "@graph": [{ "@type": ["ScholarlyArticle"], keywords: ["Games", { name: "Web" }] }] }),
      ["Games", "Web"],
    ],
    [
      "properties",
      `<a property="keywords">Games</a>, <a property="keywords">Web</a>`,
      ["Games", "Web"],
    ],
    [
      "a section property",
      `<section property="keywords"><h2>Keywords</h2><ol><li><a>Games</a></li><li><a>Web</a></li></ol></section>`,
      ["Games", "Web"],
    ],
    [
      "a heading and a list",
      `<div><h3>Author Tags</h3></div><div><ol><li><a>Games</a></li><li><a>Web</a></li></ol></div><h3>Qualifiers</h3><ul><li>Research-article</li></ul>`,
      ["Games", "Web"],
    ],
    ["links after a label", `<p><b>Keywords:</b> <a>Games</a>, <a>Web</a></p>`, ["Games", "Web"]],
    [
      "text after a label",
      `<p><strong>Palavras-chave:</strong> Jogos; Web, móvel.</p>`,
      ["Jogos", "Web, móvel"],
    ],
    [
      "elements",
      `<h2>Key words</h2><div><span>Games</span><span>Web</span></div>`,
      ["Games", "Web"],
    ],
  ])("reads %s", (_, html, expected) => {
    expect(findKeywords(parse(html))).toEqual(expected);
  });

  it.each([
    ["a search form", `<form><div>Keywords</div><ul><li>Title</li></ul></form>`],
    ["the navigation", `<nav><h3>Keywords</h3><ul><li>Browse</li></ul></nav>`],
    ["keywords of the website", `<meta name="keywords" content="digital library, papers">`],
    ["a website in JSON-LD", ld({ "@type": "WebSite", keywords: "papers" })],
    ["invalid JSON-LD", `<script type="application/ld+json">{</script>`],
    ["prose", `<h2>Keywords</h2><p>${"This section explains how to choose them ".repeat(4)}</p>`],
    ["tabs", `<div><div>Keywords</div><div>Figures</div><div>References</div></div>`],
    ["a list of links", `<ul><li><a><b>Keywords</b></a></li><li><a>Figures</a></li></ul>`],
    ["nothing", `<h1>Paper</h1><h2>Keywords</h2>`],
  ])("ignores %s", (_, html) => {
    expect(findKeywords(parse(html))).toEqual([]);
  });
});

describe("addMissingKeywords", () => {
  const doc = parse(`<meta name="citation_keywords" content="Games">`);

  it("keeps the keywords of the importer", () => {
    const items = [{ tags: [{ tag: "Web" }] }];
    addMissingKeywords(items, doc);
    expect(items).toEqual([{ tags: [{ tag: "Web" }] }]);
  });

  it("does not change several items", () => {
    const items = [{ tags: [] }, { tags: [] }];
    addMissingKeywords(items, doc);
    expect(items).toEqual([{ tags: [] }, { tags: [] }]);
  });
});

describe("import from the ACM Digital Library", () => {
  const doi = "10.1145/3785367";
  let engine, exportItems, info;

  beforeAll(async () => {
    const resolve = (file) => {
      const root = file === "/sandbox.js" ? "public" : "translators/zotero";
      const relative = file.replace(/^\/?translators\//, "");
      return pathToFileURL(path.join(process.cwd(), root, relative)).href;
    };
    vi.stubGlobal("browser", { runtime: { getURL: resolve } });
    vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const item = { type: "ARTICLE", title: "Accessibility Education", DOI: doi };
    vi.stubGlobal("fetch", async (url) =>
      url.startsWith("file:")
        ? new Response(await readFile(new URL(url), "utf8"))
        : Response.json({ items: [{ [doi]: item }] }),
    );
    vi.stubGlobal("document", parse(""));
    engine = await import("../src/utils/translateEngine.js");
    ({ exportItems } = engine);
    const { default: manifest } = await import("../translators/manifest.json");
    info = manifest.find(({ label }) => label === "ACM Digital Library");
  });
  afterAll(() => vi.unstubAllGlobals());

  it.each([
    ["old", `<div class="tags-widget"><a>Games</a><a>Web</a></div>`],
    ["other", `<h3>Author Tags</h3><ol><li><a>Games</a></li><li><a>Web</a></li></ol>`],
  ])("exports the keywords of the %s layout", async (_, html) => {
    const doc = parse(html, `https://dl.acm.org/doi/${doi}`);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("location", doc.location);
    setupTranslationContext();
    const translator = new Zotero.Translator({ ...info });
    translator.file = { path: info.path };
    translator.itemType = "journalArticle";
    const { translate } = await engine.createTranslateEngine(doc.location.href);
    const { items } = await translate(doc, [translator]);
    expect(await exportItems(items)).toContain("\tkeywords = {Games, Web},\n");
  });
});
