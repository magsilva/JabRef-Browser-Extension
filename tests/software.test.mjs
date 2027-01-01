import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { assignCitationKeys } from "../src/utils/citationKey.js";
import { buildSoftwareKey } from "../src/utils/software.js";
import { setupTranslationContext } from "../src/utils/translationContext.js";

const resolveUrl = (file) => {
  const relative = file.replace(/^\/?translators\//, "");
  const roots = file === "/sandbox.js" ? ["public"] : ["translators/jabref", "translators/zotero"];
  const candidates = roots.map((root) => path.join(process.cwd(), root, relative));
  return pathToFileURL(candidates.find(existsSync)).href;
};

const NAME = "Tesorio/pytest-xflaky";
const URL_ = `https://github.com/${NAME}`;
const API = `https://api.github.com/repos/${NAME}`;
const ABOUT = "A flaky-test hunter";
const COMMITS = `${API}/commits?per_page=100`;
const CONTRIBUTORS = `${API}/contributors?per_page=100&anon=1`;

const page = (title, type = "object") => `<html><head>
  <meta property="og:type" content="${type}"><meta property="og:title" content="${title}">
  <meta property="og:description" content="${ABOUT} - ${NAME}"></head><body></body></html>`;
const PAGE = page(`GitHub - ${NAME}: ${ABOUT}`);

const commit = (login, name, date = "2024-10-14T12:00:00Z") => ({
  author: login ? { login, type: "User" } : null,
  commit: { author: { name, date } },
});
const user = (login, type = "User") => ({ login, type });
const FIRST = commit("caioariede", "Caio Ariede", "2024-09-16T18:35:02Z");
const info = {
  name: "pytest-xflaky",
  html_url: URL_,
  description: ABOUT,
  topics: [],
  created_at: "2024-08-01T00:00:00Z",
};

let engine;
let answers;
const requests = [];
beforeAll(async () => {
  const sendMessage = async ({ url }) => {
    requests.push(url);
    if (!(url in answers)) throw new Error("HTTP request rejected with status 403");
    const { body, link } = answers[url].body ? answers[url] : { body: answers[url] };
    return {
      status: 200,
      response: JSON.stringify(body),
      responseHeaders: link ? `content-type: application/json\r\nlink: ${link}\r\n` : "",
    };
  };
  vi.stubGlobal("browser", { runtime: { getURL: resolveUrl, sendMessage } });
  vi.stubGlobal("fetch", async (url) => new Response(await readFile(new URL(url), "utf8")));
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("document", new JSDOM("").window.document);
  engine = await import("../src/utils/translateEngine.js");
});
afterAll(() => vi.unstubAllGlobals());

async function open(html, url) {
  const { document } = new JSDOM(html, { url }).window;
  vi.stubGlobal("document", document);
  vi.stubGlobal("location", document.location);
  setupTranslationContext();
  const { detect, translate } = await engine.createTranslateEngine(url);
  return { translators: await detect(), translate };
}

async function importPage(available, { url = URL_, mode, html = PAGE } = {}) {
  answers = available;
  requests.length = 0;
  const { translators, translate } = await open(html, url);
  expect(translators[0].label).toBe("GitHub Repository");
  const { items } = await translate(document, translators);
  // As done by the background script
  for (const item of items) item.accessDate = "2027-01-01";
  assignCitationKeys(items);
  return engine.exportItems(items, mode);
}

const authorsIn = (bibtex) => bibtex.match(/^\tauthor = \{(.*)\},$/m)?.[1];

describe("GitHub", () => {
  const single = {
    [API]: info,
    [COMMITS]: [commit("release", "semantic-release-bot"), FIRST],
    [CONTRIBUTORS]: [user("caioariede"), user("semantic-release-bot")],
  };

  it.each([URL_, `${URL_}/`, `${URL_}/blob/main/README.rst`, `${URL_}?tab=readme#usage`])(
    "imports %s",
    async (url) => {
      const bibtex = await importPage(single, { url });
      expect(bibtex.trim().split("\n")).toEqual([
        "@misc{software:pytest-xflaky,",
        "\thowpublished = software,",
        "\ttitle = {pytest-xflaky},",
        `\turl = {${URL_}},`,
        `\tabstract = {${ABOUT}},`,
        "\turldate = {2027-01-01},",
        "\tauthor = {Ariede, Caio},",
        "\tmonth = sep,",
        "\tyear = {2024},",
        "}",
      ]);
      expect(requests).toHaveLength(3);
    },
  );

  it("uses the type of BibLaTeX", async () => {
    const bibtex = await importPage(single, { mode: "biblatex" });
    expect(bibtex).toContain("@software{software:pytest-xflaky,");
    expect(bibtex).toContain("\tauthor = {Ariede, Caio},");
    expect(bibtex).toContain("\tdate = {2024-09-16},");
    expect(bibtex).not.toContain("howpublished");
  });

  it("lists the author of the first commit, then the other contributors", async () => {
    const last = `${API}/commits?per_page=100&page=9`;
    const bibtex = await importPage({
      [API]: info,
      [COMMITS]: {
        body: [commit("ada", "Ada Lovelace"), commit("grace", "grace")],
        link: `<${API}/commits?per_page=100&page=2>; rel="next", <${last}>; rel="last"`,
      },
      [last]: [commit("ada", "ada"), FIRST],
      [CONTRIBUTORS]: [
        user("ada"),
        user("dependabot[bot]", "Bot"),
        { type: "Anonymous", name: "ada lovelace" },
        user("grace"),
        user("caioariede"),
      ],
      "https://api.github.com/users/grace": { name: "Grace Hopper" },
    });
    expect(authorsIn(bibtex)).toBe("Ariede, Caio and Lovelace, Ada and Hopper, Grace");
    expect(bibtex).toContain("\tmonth = sep,\n\tyear = {2024},");
    expect(requests).toHaveLength(5);
  });

  it("uses the login of contributors without a name", async () => {
    const contributors = [user("caioariede"), user("nameless")];
    const bibtex = await importPage({ ...single, [CONTRIBUTORS]: contributors });
    expect(authorsIn(bibtex)).toBe("Ariede, Caio and {nameless}");
  });

  it.each(["bibtex", "biblatex"])("abbreviates more than three authors in %s", async (mode) => {
    const people = ["Ada Lovelace", "Grace Hopper", "Alan Turing"].map((name) => ({
      type: "Anonymous",
      name,
    }));
    const contributors = [...people, user("caioariede")];
    const bibtex = await importPage({ ...single, [CONTRIBUTORS]: contributors }, { mode });
    expect(authorsIn(bibtex)).toBe("Ariede, Caio and Lovelace, Ada and Hopper, Grace and others");
  });

  it("only reads the page if the limit of requests is exceeded", async () => {
    const bibtex = await importPage({});
    expect(bibtex).toContain("@misc{software:pytest-xflaky,\n\thowpublished = software,");
    expect(bibtex).toContain(`\tabstract = {${ABOUT}},`);
    expect(bibtex).not.toMatch(/\t(author|year|month) =/);
    expect(requests).toHaveLength(1);
  });

  it.each([
    ["without metadata", "<html><head></head><body></body></html>"],
    ["with the metadata of the previous page", page("GitHub Features", "website")],
  ])("imports pages %s", async (_, html) => {
    const bibtex = await importPage(single, { html });
    expect(bibtex).toContain("\tauthor = {Ariede, Caio},");
  });

  it("does not use the description of the previous page", async () => {
    const html = page("x").replace(`- ${NAME}`, "- other/project");
    expect(await importPage({}, { html })).not.toContain("abstract");
  });

  it("removes emojis from the abstract", async () => {
    const description = "🕵️‍♂️ Hunter™ for 10 ♂ :rocket: tests, a:b:c 🇧🇷";
    const bibtex = await importPage({ ...single, [API]: { ...info, description } });
    expect(bibtex).toContain("\tabstract = {Hunter™ for 10 tests, a:b:c},");
  });

  it.each([
    `${URL_}/issues/1`,
    "https://github.com/features/actions",
    "https://github.com/Tesorio",
    "https://github.com/search/advanced",
  ])("does not import %s", async (url) => {
    const { translators } = await open(PAGE, url);
    expect(translators.map(({ label }) => label)).not.toContain("GitHub Repository");
  });
});

describe("citation key of software", () => {
  it.each([
    ["ggplot2: Create Elegant Data Visualisations", "software:ggplot2"],
    ["zotero/translators: v1.0", "software:translators"],
    ["Notepad++", "software:Notepad++"],
    ["Visão Geral", "software:Visao-Geral"],
    ["", undefined],
  ])("%j", (title, key) => expect(buildSoftwareKey({ title })).toBe(key));
});
