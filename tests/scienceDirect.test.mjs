import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { completePages } from "../src/utils/articleNumbers.js";
import { countPdfPages } from "../src/utils/pdfPages.js";
import { setupTranslationContext } from "../src/utils/translationContext.js";

const resolveUrl = (file) => {
  const relative = file.replace(/^\/?translators\//, "");
  const roots = file === "/sandbox.js" ? ["public"] : ["translators/jabref", "translators/zotero"];
  const candidates = roots.map((root) => path.join(process.cwd(), root, relative));
  return pathToFileURL(candidates.find(existsSync)).href;
};

const URL_ =
  "https://www.sciencedirect.com/science/article/abs/pii/S0164121224003078?dgcid=raven_sd_via_email";
const CANONICAL_URL = "https://www.sciencedirect.com/science/article/abs/pii/S0164121224003078";
const PDF_PAGE_URL = "https://www.sciencedirect.com/pdf-redirect";
const PDF_URL = "https://pdf.sciencedirectassets.com/main.pdf";

// Reduced copy of the page and invented metadata, in the format of ScienceDirect
const page = (extra = "") => `<html><head>
  <meta name="citation_pii" content="S0164121224003078">
  <link rel="canonical" href="${CANONICAL_URL}">${extra}
  </head><body><article role="main" lang="en">
  <h1><span class="title-text">A paper</span></h1>
  <div id="export-citation"><button>Cite</button></div>
  </article></body></html>`;
const RIS = `TY  - JOUR
T1  - A paper
AU  - Doe, Jane
JO  - Journal of Systems and Software
VL  - 219
SP  - 112255
PY  - 2025
DA  - 2025/01/01/
SN  - 0164-1212
DO  - https://doi.org/10.1016/j.jss.2024.112255
UR  - https://www.sciencedirect.com/science/article/pii/S0164121224003078
KW  - Testing
AB  - The abstract.
ER  - 
`;

let engine;
beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: { getURL: resolveUrl } });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("document", new JSDOM("").window.document);
  vi.stubGlobal("DOMParser", new JSDOM("").window.DOMParser);
  engine = await import("../src/utils/translateEngine.js");
  vi.stubGlobal("fetch", async (url) => new Response(await readFile(new URL(url), "utf8")));
});
afterAll(() => vi.unstubAllGlobals());

async function importPage(html) {
  const { document } = new JSDOM(html, { url: URL_ }).window;
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", document.location);
  setupTranslationContext();
  Zotero.COHTTP.request = async (_method, url) => {
    const text = url.includes("/sdfe/arp/cite")
      ? RIS
      : `<meta http-equiv="Refresh" content="0;URL=${PDF_URL}">`;
    return {
      status: 200,
      response: text,
      responseText: text,
      responseURL: url,
      getResponseHeader: () => "text/html",
      getAllResponseHeaders: () => "",
    };
  };
  const { detect, translate } = await engine.createTranslateEngine(URL_);
  const translators = (await detect()).filter(({ label }) => label === "ScienceDirect");
  const { items } = await translate(document, translators);
  return items;
}

describe("ScienceDirect", () => {
  it("imports articles, whose metadata is read by the RIS translator", async () => {
    const items = await importPage(page());
    expect(items).toMatchObject([
      {
        title: "A paper",
        publicationTitle: "Journal of Systems and Software",
        DOI: "10.1016/j.jss.2024.112255",
        language: "en",
        abstractNote: "The abstract.",
      },
    ]);
    expect(items[0].attachments.map(({ url }) => url)).toContain(
      `${CANONICAL_URL}/pdfft?download=true`,
    );
  });

  it("follows the redirect to the PDF", async () => {
    const [item] = await importPage(
      page(`<meta name="citation_pdf_url" content="${PDF_PAGE_URL}">`),
    );
    expect(item.attachments.map(({ url }) => url)).toContain(PDF_URL);
  });
});

// A PDF without cross-reference table, which the library has to rebuild
function pdf(pages) {
  const ids = Array.from({ length: pages }, (_, index) => index + 3);
  const objects = ids.map((id) => `${id} 0 obj <</Type /Page /Parent 2 0 R>> endobj\n`);
  return new TextEncoder().encode(
    `%PDF-1.4
1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj
2 0 obj <</Type /Pages /Count ${pages} /Kids [${ids.map((id) => `${id} 0 R`).join(" ")}]>> endobj
${objects.join("")}trailer <</Root 1 0 R>>
%%EOF`,
  ).buffer;
}

describe("countPdfPages", () => {
  it("returns the number of pages", async () => {
    expect(await countPdfPages(pdf(17))).toBe(17);
    expect(await countPdfPages(pdf(1))).toBe(1);
  });

  it("rejects broken files", async () => {
    await expect(countPdfPages(new TextEncoder().encode("%PDF-1.4").buffer)).rejects.toThrow();
  });
});

describe("completePages on ScienceDirect", () => {
  const article = (fields) => ({ itemType: "journalArticle", pages: "112255", ...fields });
  const separate = async (item, url = URL_, countPages = async () => 17) => {
    await completePages([item], url, countPages);
    return item;
  };

  it.each(["bibtex", "biblatex"])(
    "exports the article number and the pages to %s",
    async (mode) => {
      const [item] = await importPage(page());
      await separate(item, URL_, () => countPdfPages(pdf(17)));
      const exported = await engine.exportItems([item], mode);
      expect(exported).toMatch(/\bnumber = \{112255\}/);
      expect(exported).toMatch(/\bpages = \{1--17\}/);
    },
  );

  it("omits the pages if the PDF is not available", async () => {
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    const [item] = await importPage(page());
    await separate(item, URL_, () => Promise.reject(new Error("HTTP 403")));
    const exported = await engine.exportItems([item]);
    expect(exported).toMatch(/\bnumber = \{112255\}/);
    expect(exported).not.toMatch(/\bpages\b/);
  });

  it.each([
    [{ pages: "101-117" }],
    [{ issue: "3", pages: "101-117" }],
    [{ pages: undefined }],
    [{ itemType: "bookSection", pages: "12" }],
  ])("does not change articles with %j", async (fields) => {
    const countPages = vi.fn();
    expect(await separate(article(fields), URL_, countPages)).toEqual(article(fields));
    expect(countPages).not.toHaveBeenCalled();
  });

  it("also applies to library proxies", async () => {
    expect(
      await separate(
        article(),
        "https://www-sciencedirect-com.proxy.example.org/science/article/1",
      ),
    ).toMatchObject({ issue: "112255", pages: "1-17" });
  });

  it("keeps the article number in the pages if there is an issue", async () => {
    expect(await separate(article({ issue: "3" }))).toMatchObject({
      issue: "3",
      pages: "112255:1-17",
    });
  });
});

describe("completePages on other websites", () => {
  const MDPI = "https://www.mdpi.com/2078-2489/14/1/3";
  const paper = (fields) => ({
    itemType: "journalArticle",
    title: "A paper",
    creators: [],
    tags: [],
    attachments: [],
    volume: "14",
    issue: "1",
    pages: "3",
    ...fields,
  });
  const complete = async (item, countPages = async () => 20) => {
    await completePages([item], MDPI, countPages);
    return item;
  };

  it.each(["bibtex", "biblatex"])("exports the paper number and its pages to %s", async (mode) => {
    const item = await complete(paper(), () => countPdfPages(pdf(20)));
    const exported = await engine.exportItems([item], mode);
    expect(exported).toMatch(/\bnumber = \{1\}/);
    expect(exported).toMatch(/\bpages = \{3:1--20\}/);
  });

  it.each([
    [{ itemType: "conferencePaper" }, "3:1-20"],
    [{ issue: undefined }, "3:1-20"],
    [{ pages: 3 }, "3:1-20"],
    [{ pages: "e0112255" }, "e0112255:1-20"],
  ])("completes papers with %j", async (fields, pages) => {
    expect(await complete(paper(fields))).toEqual(paper({ ...fields, pages }));
  });

  it("prefers the length provided by the website", async () => {
    const countPages = vi.fn();
    expect(await complete(paper({ numPages: "12" }), countPages)).toMatchObject({
      pages: "3:1-12",
    });
    expect(countPages).not.toHaveBeenCalled();
  });

  it("keeps the number if the length is unknown or a single page", async () => {
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    expect(await complete(paper(), () => Promise.reject(new Error("HTTP 403")))).toEqual(paper());
    expect(await complete(paper(), async () => 1)).toEqual(paper());
  });

  it.each([
    [{ pages: "101-117" }],
    [{ pages: "101–117" }],
    [{ pages: "3:1–3:20" }],
    [{ pages: "5, 7" }],
    [{ pages: "iv" }],
    [{ pages: undefined }],
    [{ itemType: "bookSection" }],
  ])("does not change publications with %j", async (fields) => {
    const countPages = vi.fn();
    expect(await complete(paper(fields), countPages)).toEqual(paper(fields));
    expect(countPages).not.toHaveBeenCalled();
  });
});
