import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  addCrossref,
  exportItemsWithCrossref,
  findJournalEntry,
  withoutInheritedFields,
} from "../src/utils/journalCrossref.js";

const BASE_URL = "http://localhost:23119/";
const ACM_NAMES = [
  "ACM",
  "Association for Computing Machinery",
  "Association for Computing Machinery (ACM)",
];

const paper = {
  itemType: "journalArticle",
  title: "Accessibility Education for Software Engineers",
  publicationTitle: "ACM Transactions on Computing Education",
  journalAbbreviation: "ACM Trans. Comput. Educ.",
  ISSN: "1946-6226",
  volume: "26",
};
const toce = {
  type: "journal",
  key: "journal:acm:toce",
  journal: "ACM Transactions on Computing Education",
  publisher: "Association for Computing Machinery",
  address: "New York, NY, USA",
  issn: "1946-6226",
};

/** Evaluates the subset of JabRef's search syntax that the extension uses. */
function matches(entry, query) {
  const tokens = query.match(/"(?:\\"|[^"])*"|[()]|==!|=~|==|!=|=|[\w-]+/g);
  let position = 0;
  const next = () => tokens[position++];

  function comparison() {
    if (tokens[position] === "(") {
      next();
      const result = disjunction();
      expect(next()).toBe(")");
      return result;
    }
    const field = next();
    const operator = next();
    const term = next().slice(1, -1).replaceAll('\\"', '"');
    const value = { ...entry, entrytype: entry.type, citationkey: entry.key }[field] ?? "";
    if (term === "") return operator === "!=" ? value !== "" : value === "";
    if (operator === "=~") return new RegExp(term, "i").test(value);
    if (operator === "==!") return value === term;
    if (operator === "==") return value.toLowerCase() === term.toLowerCase();
    expect(operator).toBe("=");
    return value.toLowerCase().includes(term.toLowerCase());
  }
  function conjunction() {
    let result = comparison();
    while (tokens[position] === "AND") {
      next();
      result = comparison() && result;
    }
    return result;
  }
  function disjunction() {
    let result = conjunction();
    while (tokens[position] === "OR") {
      next();
      result = conjunction() || result;
    }
    return result;
  }

  const result = disjunction();
  expect(position).toBe(tokens.length);
  return result;
}

/** Mocks the HTTP server of JabRef. */
function openInJabRef(current, others = []) {
  const libraries = { current, others };
  fetch.mockImplementation(async (url, options = {}) => {
    if (url === `${BASE_URL}libraries:query`) {
      const { queries } = JSON.parse(options.body);
      const results = queries.map((query) => ({
        query,
        matches: Object.entries(libraries).flatMap(([libraryId, entries]) =>
          entries
            .filter((entry) => matches(entry, query))
            .map((entry) => ({ libraryId, entryId: entry.key ?? "{NONE}" })),
        ),
      }));
      return Response.json({ results });
    }
    const prefix = `${BASE_URL}libraries/current/entries/`;
    expect(url.startsWith(prefix)).toBe(true);
    const key = decodeURIComponent(url.slice(prefix.length));
    const found = current.some((entry) => entry.key === key);
    return new Response("", { status: found ? 200 : 404 });
  });
}

const find = (item = paper) => findJournalEntry(item, BASE_URL);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("findJournalEntry", () => {
  it("finds the journal and what it provides", async () => {
    openInJabRef([toce]);
    expect(await find()).toEqual({
      key: "journal:acm:toce",
      covered: { issn: true, publisher: true, place: true },
    });
  });

  it.each([{ issn: "19466226" }, { issn: undefined, "e-issn": "1946-6226" }])(
    "accepts a matching ISSN regardless of name and publisher: %o",
    async (fields) => {
      openInJabRef([{ ...toce, journal: "TOCE", publisher: "Other", ...fields }]);
      const entry = await find({ ...paper, publisher: "ACM" });
      expect(entry.key).toBe(toce.key);
      expect(entry.covered.issn).toBe(true);
    },
  );

  it("accepts any of several ISSNs", async () => {
    openInJabRef([{ ...toce, journal: "TOCE" }]);
    expect((await find({ ...paper, ISSN: "0000-0000, 1946-6226" }))?.key).toBe(toce.key);
  });

  it("matches by name, keeping fields that the journal does not provide", async () => {
    openInJabRef([{ type: "journal", key: "toce", journal: toce.journal.toUpperCase() }]);
    expect(await find()).toEqual({
      key: "toce",
      covered: { issn: false, publisher: false, place: false },
    });
  });

  it("matches by journaltitle and by abbreviation", async () => {
    openInJabRef([{ type: "journal", key: "toce", journaltitle: paper.journalAbbreviation }]);
    expect((await find())?.key).toBe("toce");
  });

  it("treats all spellings of ACM as the same publisher", async () => {
    for (const stored of ACM_NAMES) {
      openInJabRef([{ ...toce, issn: undefined, publisher: stored }]);
      for (const publisher of ACM_NAMES) {
        expect((await find({ ...paper, publisher }))?.key).toBe(toce.key);
      }
    }
  });

  it("rejects a different publisher when matching by name", async () => {
    openInJabRef([{ ...toce, issn: undefined, publisher: "Springer" }]);
    expect(await find({ ...paper, publisher: "ACM" })).toBeNull();
  });

  it("matches the example without ISSN", async () => {
    const journal = "Transactions on Computing Education";
    openInJabRef([{ ...toce, journal, "e-issn": toce.issn, issn: undefined }]);
    for (const names of [
      { publicationTitle: "ACM Trans. Comput. Educ.", journalAbbreviation: undefined },
      { publicationTitle: "ACM Trans. Comput. Educ." },
      {},
    ]) {
      const publisher = "Association for Computing Machinery";
      expect(await find({ ...paper, ISSN: undefined, publisher, ...names })).toEqual({
        key: "journal:acm:toce",
        covered: { issn: false, publisher: true, place: true },
      });
    }
  });

  const similar = [
    ["ACM Trans. Comput. Educ.", "Transactions on Computing Education", "ACM"],
    ["ACM Trans Comput Educ", "ACM Transactions on Computing Education", "ACM"],
    ["ACM Transactions on Computing Education", "Trans. Comput. Educ.", "ACM"],
    [
      "Transactions on Computing Education",
      "ACM Transactions on Computing Education (TOCE)",
      "ACM",
    ],
    ["Association for Computing Machinery Computing Surveys", "ACM Comput. Surv.", "ACM"],
    ["Commun. ACM", "Communications of the ACM", "ACM"],
    ["J. ACM", "Journal of the ACM", "ACM"],
    ["IEEE Trans. Softw. Eng.", "Transactions on Software Engineering", "IEEE"],
    ["IEEE Trans. Softw. Engng.", "IEEE Transactions on Software Engineering", "IEEE"],
    ["Comput. Educ.", "Computers & Education", "Elsevier BV"],
    ["Computers and Education", "Computers & Education", "Elsevier"],
    ["Rev. Saúde Pública", "Revista de Saúde Pública", "USP"],
    ["Int. J. Hum.-Comput. Stud.", "International Journal of Human-Computer Studies", "Elsevier"],
    ["Proc. Natl. Acad. Sci.", "Proceedings of the National Academy of Sciences", "NAS"],
    ["The Computer Journal", "Computer Journal", "OUP"],
  ];
  it.each(similar)("recognises %s as %s", async (name, journal, publisher) => {
    openInJabRef([{ type: "journal", key: "j", journal, publisher }]);
    expect((await find({ publicationTitle: name, publisher }))?.key).toBe("j");
    openInJabRef([{ type: "journal", key: "j", journaltitle: name, publisher }]);
    expect((await find({ publicationTitle: journal, publisher }))?.key).toBe("j");
  });

  it.each([
    ["ACM Trans. Comput. Educ.", "Transactions on Computing Systems"],
    ["ACM Trans. Comput. Educ.", "Transactions on Computing"],
    ["ACM Trans. Comput. Educ.", "Journal on Computing Education"],
    ["ACM Trans. Comput. Educ.", "IEEE Transactions on Computing Education"],
    ["ACM Trans. Comput. Educ.", "Education"],
    ["ACM Transactions on Computing Education", "Transactions on Computer Education"],
    ["ACM Transactions on Database Systems", "Transactions on Data Systems"],
    ["Computers & Education", "Computers in Education"],
    ["ACM Transactions on Networking", "IEEE/ACM Transactions on Networking"],
    ["ACM", "Journal"],
  ])("distinguishes %s from %s", async (name, journal) => {
    openInJabRef([{ type: "journal", key: "j", journal, publisher: "ACM" }]);
    expect(await find({ publicationTitle: name, publisher: "ACM" })).toBeNull();
    openInJabRef([{ type: "journal", key: "j", journal: name, publisher: "ACM" }]);
    expect(await find({ publicationTitle: journal, publisher: "ACM" })).toBeNull();
  });

  it("accepts names stored without accents", async () => {
    openInJabRef([{ type: "journal", key: "j", journal: "Revista de Saude Publica" }]);
    for (const publicationTitle of ["Revista de Saúde Pública", "Rev. Saúde Públ."]) {
      expect((await find({ publicationTitle }))?.key).toBe("j");
    }
  });

  it("requires the same publisher for similar names", async () => {
    const journal = "Transactions on Education";
    openInJabRef([{ type: "journal", key: "j", journal, publisher: "Macmillan" }]);
    expect(await find({ publicationTitle: "ACM Trans. Educ.", publisher: "ACM" })).toBeNull();
    expect(await find({ publicationTitle: "ACM Trans. Educ." })).toBeNull();
    openInJabRef([{ type: "journal", key: "j", journal, publisher: "ACM Press" }]);
    expect((await find({ publicationTitle: "ACM Trans. Educ." }))?.key).toBe("j");
  });

  it("does not choose between journals with the same abbreviation, unless the name is known", async () => {
    const entry = { type: "journal", publisher: "Elsevier" };
    openInJabRef([
      { ...entry, key: "a", journal: "Computers & Education" },
      { ...entry, key: "b", journal: "Computing Education" },
    ]);
    const item = { publicationTitle: "Comput. Educ.", publisher: "Elsevier" };
    expect(await find(item)).toBeNull();
    expect((await find({ ...item, publicationTitle: "Computing Education" }))?.key).toBe("b");
  });

  it("accepts misc entries, but not publications stored as misc", async () => {
    openInJabRef([
      { ...toce, type: "misc" },
      { ...toce, type: "misc", key: "paper", author: "Doe, Jane" },
    ]);
    expect((await find())?.key).toBe(toce.key);
  });

  it("prefers journal over misc", async () => {
    openInJabRef([{ ...toce, type: "misc", key: "misc" }, toce]);
    expect((await find())?.key).toBe(toce.key);
  });

  it("ignores other entry types and entries without a journal name or key", async () => {
    openInJabRef([
      { ...toce, type: "article", key: "article" },
      { ...toce, journal: undefined, title: toce.journal },
      { ...toce, key: undefined },
    ]);
    expect(await find()).toBeNull();
  });

  it("prefers the matching name among several matching ISSNs", async () => {
    openInJabRef([{ ...toce, key: "old", journal: "Former Name" }, toce]);
    expect((await find())?.key).toBe(toce.key);
  });

  it("does not choose between equally good matches", async () => {
    openInJabRef([toce, { ...toce, key: "duplicate" }]);
    expect(await find()).toBeNull();
  });

  it("ignores matches in other libraries", async () => {
    openInJabRef([], [toce]);
    expect(await find()).toBeNull();
    // Same key, but an unrelated entry in the current library
    openInJabRef([{ type: "book", key: toce.key }], [toce]);
    expect(await find()).toBeNull();
  });

  it("escapes quotes", async () => {
    const name = 'Journal of "Quoted" Names';
    openInJabRef([{ type: "journal", key: "quoted", journal: name }]);
    expect((await find({ publicationTitle: name }))?.key).toBe("quoted");
  });
});

describe("withoutInheritedFields", () => {
  it("removes only covered fields and leaves the item untouched", () => {
    const item = { ...paper, publisher: "ACM", place: "New York" };
    const result = withoutInheritedFields(item, { issn: true, publisher: false, place: true });
    expect(result).toEqual({
      itemType: "journalArticle",
      title: paper.title,
      volume: "26",
      publisher: "ACM",
    });
    expect(item.ISSN).toBe("1946-6226");
  });
});

describe("addCrossref", () => {
  it("inserts the field after the citation key", () => {
    expect(addCrossref("\n@article{a_b_2026,\n\ttitle = {@misc{x}},\n}\n", "j:$&")).toBe(
      "\n@article{a_b_2026,\n\tcrossref = {j:$&},\n\ttitle = {@misc{x}},\n}\n",
    );
  });
});

describe("exportItemsWithCrossref", () => {
  const exportItems = vi.fn(async (items) =>
    items.map((item) => `\n@x{${item.title},\n\tj = {${item.publicationTitle}},\n}`).join("\n"),
  );
  const run = (items) => exportItemsWithCrossref(items, "bibtex", BASE_URL, exportItems);
  beforeEach(() => {
    exportItems.mockClear();
  });

  it("links articles and leaves other items unchanged", async () => {
    openInJabRef([toce]);
    const book = { itemType: "book", title: "Book" };
    const bibtex = await run([paper, book, { ...paper, title: "Second" }]);
    expect(bibtex.match(/crossref = \{journal:acm:toce\}/g)).toHaveLength(2);
    expect(exportItems.mock.calls[1]).toEqual([[book], "bibtex"]);
    // The journal is looked up once: search, current library, details
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["JabRef is closed", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["JabRef is too old", async () => new Response("", { status: 404 })],
    ["the answer is malformed", async () => Response.json({})],
  ])("exports everything if %s", async (_, answer) => {
    fetch.mockImplementation(answer);
    await run([paper, paper]);
    expect(exportItems.mock.calls).toEqual([[[paper, paper], "bibtex"]]);
  });

  it("exports everything if JabRef does not answer in time", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort());
    fetch.mockImplementation(async (_url, { signal }) => signal.throwIfAborted());
    await run([paper]);
    expect(timeout).toHaveBeenCalledWith(3000);
    expect(exportItems.mock.calls).toEqual([[[paper], "bibtex"]]);
  });
});
