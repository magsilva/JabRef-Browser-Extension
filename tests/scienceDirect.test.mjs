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
