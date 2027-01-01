import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const resolveUrl = (file) => {
  const relative = file.replace(/^\/?translators\//, "");
  const roots = file === "/sandbox.js" ? ["public"] : ["translators/jabref", "translators/zotero"];
  const candidates = roots.map((root) => path.join(process.cwd(), root, relative));
  return pathToFileURL(candidates.find(existsSync)).href;
};

let exportItems;
beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: { getURL: resolveUrl } });
  vi.stubGlobal("fetch", async (url) => new Response(await readFile(new URL(url), "utf8")));
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  ({ exportItems } = await import("../src/utils/translateEngine.js"));
});
afterAll(() => vi.unstubAllGlobals());

describe("copyright", () => {
  it.each(["bibtex", "biblatex"])("is not exported to %s", async (mode) => {
    const item = {
      itemType: "journalArticle",
      title: "On computable numbers",
      publicationTitle: "Information",
      rights: "http://creativecommons.org/licenses/by/3.0/",
      creators: [{ firstName: "Alan", lastName: "Turing", creatorType: "author" }],
      tags: [],
      attachments: [],
      notes: [],
    };
    const entry = await exportItems([item], mode);
    expect(entry).toMatch(/title = \{On computable numbers\}/);
    expect(entry).not.toMatch(/copyright|rights|creativecommons/i);
    // The imported item itself is not changed
    expect(item.rights).toBeDefined();
  });
});
