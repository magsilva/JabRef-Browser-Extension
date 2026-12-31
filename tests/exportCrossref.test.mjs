import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getAccessDate } from "../src/utils/accessDate.js";
import { selectAttachments } from "../src/utils/attachments.js";
import { assignCitationKeys } from "../src/utils/citationKey.js";
import { exportItemsWithCrossref } from "../src/utils/journalCrossref.js";

// The real export translators run with a minimal browser environment
const resolveUrl = (file) => {
  const relative = file.replace(/^translators\//, "translators/zotero/");
  const root = relative === "/sandbox.js" ? "public" : ".";
  return pathToFileURL(path.join(process.cwd(), root, relative)).href;
};

let exportItems;
beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: { getURL: resolveUrl } });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url) => {
    if (url.startsWith("file:")) return new Response(await readFile(new URL(url), "utf8"));
    if (url.endsWith("libraries:query")) return answerQuery();
    return new Response("");
  });
  ({ exportItems } = await import("../src/utils/translateEngine.js"));
});

let queries = 0;
// Everything asked for matches a single entry
const answerQuery = () => {
  queries++;
  const result = { matches: [{ libraryId: "library", entryId: "journal:acm:toce" }] };
  return Response.json({ results: Array(20).fill(result) });
};

const paper = {
  itemType: "journalArticle",
  title: "Accessibility Education for Software Engineers",
  creators: [{ firstName: "P D", lastName: "Parthasarathy", creatorType: "author" }],
  date: "2026-02-01",
  publicationTitle: "ACM Transactions on Computing Education",
  journalAbbreviation: "ACM Trans. Comput. Educ.",
  ISSN: "1946-6226",
  volume: "26",
  issue: "2",
  DOI: "10.1145/3785367",
  attachments: [],
  tags: [],
  notes: [],
};

describe("export with crossref", () => {
  it.each(["bibtex", "biblatex"])("replaces the journal fields in %s", async (mode) => {
    const full = await exportItems([paper], mode);
    expect(full).toMatch(/\tjournal(title)? = \{\{?ACM\}? Transactions on Computing Education\}/);
    expect(full).toContain("issn = {1946-6226}");

    queries = 0;
    const linked = await exportItemsWithCrossref([paper], mode, "http://jabref/", exportItems);
    expect(queries).toBe(2);
    const inherited = /^\t(journal|journaltitle|shortjournal|issn) = .*\n/gm;
    expect(linked).toBe(
      full
        .replace(inherited, "")
        .replace(/@article\{.*\n/, (start) => `${start}\tcrossref = {journal:acm:toce},\n`),
    );
  });
});

describe("export of conference papers with crossref", () => {
  it.each(["bibtex", "biblatex"])("replaces the proceedings fields in %s", async (mode) => {
    const conferencePaper = {
      ...paper,
      itemType: "conferencePaper",
      publicationTitle: undefined,
      journalAbbreviation: undefined,
      issue: undefined,
      proceedingsTitle: "2nd International Conference on AI Foundation Models (Forge 2026)",
      publisher: "ACM",
      place: "New York, NY, USA",
      ISBN: "979-8-4007-1111-1",
      series: "FORGE '26",
    };
    assignCitationKeys([conferencePaper]);
    const full = await exportItems([conferencePaper], mode);
    expect(full).toContain("\tbooktitle = {2nd International Conference on");

    const linked = await exportItemsWithCrossref(
      [conferencePaper],
      mode,
      "http://jabref/",
      exportItems,
    );
    const inherited =
      /^\t(booktitle|publisher|address|location|isbn|issn|series|volume|date|month|year) = .*\n/gm;
    expect(full.match(inherited)).toHaveLength(mode === "bibtex" ? 9 : 8);
    expect(linked).toContain("@inproceedings{P.Parthasarathy:2026,");
    expect(linked).toBe(
      full
        .replace(inherited, "")
        .replace(/@inproceedings\{.*\n/, (start) => `${start}\tcrossref = {journal:acm:toce},\n`),
    );
  });
});

describe("citation key", () => {
  it.each(["bibtex", "biblatex"])("is exported in %s", async (mode) => {
    // The export translators simplify the keys that they generate for recently added items
    const items = [1, 2].map(() => ({
      ...paper,
      dateAdded: "2026-12-31",
      extra: "Citation Key: x",
    }));
    assignCitationKeys(items);
    const linked = await exportItemsWithCrossref(items, mode, "http://jabref/", exportItems);
    expect(linked).toContain("@article{P.Parthasarathy:2026,\n\tcrossref = {journal:acm:toce},");
    expect(linked).toContain("@article{P.Parthasarathy:2026a,\n\tcrossref = {journal:acm:toce},");
  });
});

describe("citation count", () => {
  it.each(["bibtex", "biblatex"])("is exported in %s", async (mode) => {
    const items = [{ ...paper, citationCount: 4 }, { ...paper }, { ...paper, citationCount: 0 }];
    assignCitationKeys(items);
    const counts = (bibtex) =>
      bibtex.split(/^@/m).map((entry) => entry.match(/^\tcitationcount = \{(\d+)\},$/m)?.[1]);

    expect(counts(await exportItems(items, mode))).toEqual([undefined, "4", undefined, "0"]);
    const linked = await exportItemsWithCrossref(items, mode, "http://jabref/", exportItems);
    expect(linked).toContain("\tcrossref = {journal:acm:toce},");
    expect(counts(linked)).toEqual([undefined, "4", undefined, "0"]);
  });
});

describe("braces in titles", () => {
  const titles = [
    // Capitalized words
    [
      "Accessibility Education for Software Engineers: Evaluating the Impact of Game-Based Learning",
      "Accessibility Education for Software Engineers: Evaluating the Impact of Game-Based Learning",
    ],
    [
      "Teaching HTML and UML-Based APIs in LaTeX",
      "Teaching {HTML} and {UML}-Based {API}s in {LaTeX}",
    ],
    [
      "Java and Python-Based Courses: Python's Role in Latin America",
      "{Java} and {Python}-Based Courses: {Python}'s Role in {Latin America}",
    ],
    ["From C++ and C# to R: A Study", "From {C++} and {C\\#} to {R}: A Study"],
    [
      "IDEs, GPUs, PhDs and Mobile OSes: DevOps for <i>LLMs</i> on AWS",
      "{IDE}s, {GPU}s, {PhD}s and Mobile {OS}es: {DevOps} for \\textit{{LLM}s} on {AWS}",
    ],
    ["APIs", "{API}s"],
    ["Managing R&D & Javanese Culture", "Managing R\\&D \\& Javanese Culture"],
    ["The <i>Java</i> Way in JavaScript", "The \\textit{Java} Way in {JavaScript}"],
    // Only names are capitalized
    [
      "A study of novice programmers using Greenfoot: The case of students in Maringá",
      "A study of novice programmers using {Greenfoot}: The case of students in {Maringá}",
    ],
  ];

  it.each(["bibtex", "biblatex"])("keep the braces of the field in %s", async (mode) => {
    const bibtex = await exportItems([{ ...paper, tags: [{ tag: "APIs" }] }], mode);
    expect(bibtex).toMatch(/\tkeywords = \{(APIs|\{API\}s)\},\n/);
  });

  it.each(["bibtex", "biblatex"])("use the configured names in %s", async (mode) => {
    const title = "GitHub Copilot, Scratch, C# and Q&A.Net (Beta) at Coca-Cola for Java Courses";
    const names = "Scratch,GitHub  Copilot\nC#, , Q&A.Net (Beta), Coca-Cola, [a-z]*|\\";
    const withNames = await exportItems([{ ...paper, title }], mode, names);
    expect(withNames).toContain(
      "\ttitle = {{GitHub Copilot}, {Scratch}, {C\\#} and {Q\\&A.Net (Beta)} at {Coca-Cola} for Java Courses},\n",
    );
    const withoutNames = await exportItems([{ ...paper, title }], mode, "");
    expect(withoutNames).toContain(
      "\ttitle = {{GitHub} Copilot, Scratch, C\\# and Q\\&A.Net (Beta) at Coca-Cola for Java Courses},\n",
    );
  });

  describe.each(["bibtex", "biblatex"])("in %s", (mode) => {
    it.each(titles)("only protect acronyms and names: %s", async (title, expected) => {
      const bibtex = await exportItems([{ ...paper, title, shortTitle: title }], mode);
      expect(bibtex).toContain(`\ttitle = {${expected}},\n`);
      expect(bibtex).toContain(`\tshorttitle = {${expected}},\n`);
    });
  });
});

describe("access date", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each(["bibtex", "biblatex"])("is exported as the local date in %s", async (mode) => {
    vi.stubEnv("TZ", "America/Sao_Paulo");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T01:23:04.004Z") });

    const item = {
      ...paper,
      DOI: undefined,
      url: "https://example.org/",
      accessDate: getAccessDate(),
    };
    expect(await exportItems([item], mode)).toContain("\turldate = {2026-12-30},\n");
  });
});

describe.each(["bibtex", "biblatex"])("url and urldate in %s", (mode) => {
  const online = { ...paper, url: "https://example.org/paper", accessDate: "2026-12-30" };
  const doi = "10.1145/3785367";

  it.each([
    ["an article", online],
    ["a book", { ...online, itemType: "book" }],
    ["a DOI in the extra field", { ...online, DOI: undefined, extra: `PMID: 1\nDOI: ${doi}` }],
  ])("are omitted if there is a DOI: %s", async (_, item) => {
    const bibtex = await exportItems([item], mode);
    expect(bibtex).toContain(`doi = {${doi}}`);
    expect(bibtex).not.toMatch(/^\turl(date)? = /m);
    expect(item.url).toBe("https://example.org/paper");
  });

  it.each([
    ["no DOI", {}],
    ["an empty DOI", { DOI: "" }],
    ["an unrelated extra field", { extra: "PMID: 1" }],
  ])("are kept otherwise: %s", async (_, fields) => {
    const bibtex = await exportItems([{ ...online, DOI: undefined, ...fields }], mode);
    expect(bibtex).toContain("\turl = {https://example.org/paper},\n");
    expect(bibtex).toContain("\turldate = {2026-12-30},\n");
  });

  it("are decided for each entry", async () => {
    const bibtex = await exportItems([online, { ...online, DOI: undefined }], mode);
    expect(bibtex.match(/^\turl = /gm)).toHaveLength(1);
    expect(bibtex.match(/^\turldate = /gm)).toHaveLength(1);
  });
});

describe.each(["bibtex", "biblatex"])("file in %s", (mode) => {
  const attachments = [
    { title: "PDF", url: "https://example.org/a.pdf", mimeType: "application/pdf" },
    { title: "Data", url: "https://example.org/data" },
    { title: "Link", url: "https://example.org/link", mimeType: "text/html", snapshot: false },
    { title: "Snapshot", url: "https://example.org/page", mimeType: "text/html" },
    { title: "Missing", mimeType: "application/pdf" },
  ];

  it.each([
    [true, ["Snapshot"]],
    [false, []],
  ])("with snapshots %s has %j", async (takeSnapshots, expected) => {
    const item = { ...paper, attachments: structuredClone(attachments) };
    selectAttachments(item, { takeSnapshots });
    const bibtex = await exportItems([item], mode);

    const file = bibtex.match(/^\tfile = \{(.*)\},$/m)?.[1];
    expect(file?.split(";").map((entry) => entry.split(":")[0]) ?? []).toEqual(expected);
    if (!expected.length) expect(bibtex).not.toMatch(/\bfile\b/);
  });
});
