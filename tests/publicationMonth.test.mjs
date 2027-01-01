import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { addMissingMonth, findIssueMonth } from "../src/utils/publicationMonth.js";
import { setupTranslationContext } from "../src/utils/translationContext.js";

const doi = "10.1002/spe.3381";
const URL_ = `https://onlinelibrary.wiley.com/doi/full/${doi}?campaign=wolearlyview`;
const parse = (html, url = URL_) => new JSDOM(html, { url }).window.document;

const article = { volume: "55", issue: "3", year: "2025" };
const issueInfo = (date) =>
  `<div><p><a href="/toc/1097024x/2025/55/3">Volume<span>55</span>, Issue<span>3</span></a></p>
  <!-- date --><p>${date}</p><p>Pages 411-432</p></div>`;

describe("findIssueMonth", () => {
  it.each([
    ["the next line", issueInfo("March 2025"), 3],
    ["a full date", issueInfo("15 September 2025"), 9],
    ["an abbreviation", issueInfo("Sept. 2025"), 9],
    ["several months", issueInfo("January/February 2025"), 1],
    ["the same line", `<p>Volume 55, Issue 3 (May 2025)</p>`, 5],
    ["a line break", `<div><a>Volume 55, Issue 3</a><br>May 2025</div>`, 5],
    [
      "lines in a common element",
      `<div><div>Volume 55, Issue 3</div><div><p>May 2025</p><p>${"June ".repeat(30)}</p></div></div>`,
      5,
    ],
    [
      "the issue of the article instead of another one",
      `<div><p>Volume 54, Issue 3</p><p>April 2025</p></div>${issueInfo("March 2025")}`,
      3,
    ],
  ])("reads %s", (_, html, expected) => {
    expect(findIssueMonth(parse(html), article)).toBe(expected);
  });

  it.each([
    ["a season", issueInfo("Spring 2025")],
    ["another year", issueInfo("December 2024")],
    ["words that start like a month", issueInfo("Marine Decisions 2025")],
    [
      "other dates",
      `<p>Volume 55, Issue 3</p><p>Pages 411-432</p><p>First published: May 2025</p>`,
    ],
    ["the navigation", `<nav>${issueInfo("March 2025")}</nav>`],
    ["early view", `<div><p>Early View</p><p>March 2025</p></div>`],
  ])("ignores %s", (_, html) => {
    expect(findIssueMonth(parse(html), article)).toBeUndefined();
  });
});

describe("addMissingMonth", () => {
  const item = { itemType: "journalArticle", date: "2025", volume: "55", issue: "3" };
  const add = (items, url) => {
    addMissingMonth(items, parse(issueInfo("March 2025"), url));
    return items.map(({ date }) => date);
  };

  it.each([
    "https://onlinelibrary.wiley.com/doi/10.1/x",
    "https://agupubs.onlinelibrary.wiley.com/doi/10.1/x",
    "https://onlinelibrary-wiley-com.proxy.example.org/doi/10.1/x",
  ])("adds the month at %s", (url) => {
    expect(add([{ ...item }], url)).toEqual(["2025-03"]);
  });

  it("keeps the month of the importer", () => {
    expect(add([{ ...item, date: "2025-04" }])).toEqual(["2025-04"]);
  });

  it("does not change several items, chapters or other websites", () => {
    expect(add([{ ...item }, { ...item }])).toEqual(["2025", "2025"]);
    expect(add([{ ...item, itemType: "bookSection" }])).toEqual(["2025"]);
    expect(add([{ ...item }], "https://example.org/")).toEqual(["2025"]);
  });
});

describe("import from Wiley Online Library", () => {
  let engine, info;

  beforeAll(async () => {
    const resolve = (file) => {
      const root = file === "/sandbox.js" ? "public" : "translators/zotero";
      const relative = file.replace(/^\/?translators\//, "");
      return pathToFileURL(path.join(process.cwd(), root, relative)).href;
    };
    vi.stubGlobal("browser", { runtime: { getURL: resolve } });
    vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubGlobal("document", parse(""));
    engine = await import("../src/utils/translateEngine.js");
    const { default: manifest } = await import("../translators/manifest.json");
    info = manifest.find(({ label }) => label === "Wiley Online Library");
  });
  afterAll(() => vi.unstubAllGlobals());

  it.each([
    ["adds the missing month", "", "mar"],
    ["keeps the month of the citation", "month = {apr},", "apr"],
  ])("%s", async (_, month, expected) => {
    const bibtex = `@article{key, author = {Doe, Jane}, title = {Languages}, journal = {Software},
      volume = {55}, number = {3}, doi = {${doi}}, ${month} year = {2025}}`;
    vi.stubGlobal("fetch", async (url) =>
      String(url).startsWith("file:")
        ? new Response(await readFile(new URL(url), "utf8"))
        : new Response(bibtex),
    );
    const doc = parse(
      `<head><meta name="citation_doi" content="${doi}"></head>${issueInfo("March 2025")}`,
    );
    vi.stubGlobal("document", doc);
    vi.stubGlobal("location", doc.location);
    setupTranslationContext();
    const translator = new Zotero.Translator({ ...info });
    translator.file = { path: info.path };
    translator.itemType = "journalArticle";
    const { translate } = await engine.createTranslateEngine(doc.location.href);
    const { items } = await translate(doc, [translator]);
    const exported = await engine.exportItems(items);
    expect(exported).toContain(`\tmonth = ${expected},\n`);
    expect(exported).toContain("\tyear = {2025},\n");
  });
});
