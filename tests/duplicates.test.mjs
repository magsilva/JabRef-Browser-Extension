import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { findDuplicates } from "../src/utils/duplicates.js";
import { BASE_URL, openInJabRef } from "./jabrefMock.mjs";

const author = (lastName, firstName = "A") => ({ lastName, firstName, creatorType: "author" });
const paper = {
  itemType: "journalArticle",
  title: "Accessibility Education for Software Engineers: The Impact of Game-Based Learning",
  creators: [author("Parthasarathy", "P D"), author("Joshi", "Swaroop")],
  DOI: "10.1145/3785367",
};
const entry = {
  type: "article",
  key: "P.Parthasarathy-Swaroop.Joshi:2026",
  title: paper.title,
  author: "Parthasarathy, P D and Joshi, Swaroop",
  doi: "10.1145/3785367",
};
const unrelated = { type: "article", key: "other", title: "Other", author: "Doe, Jane" };

const exportAs = (type) => async () => `\n@${type}{key,\n}\n`;
const find = async (fields = {}, type = "article") => {
  const item = { ...paper, ...fields };
  return (await findDuplicates([item], BASE_URL, exportAs(type))).get(item);
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("by DOI", () => {
  const byDoi = { ...entry, title: "Renamed", author: "Someone Else" };

  it.each(["10.1145/3785367", "https://doi.org/10.1145/3785367", "doi:10.1145/3785367"])(
    "finds %s",
    async (doi) => {
      openInJabRef([unrelated, { ...byDoi, doi }]);
      expect(await find()).toEqual({ key: entry.key, criterion: "doi" });
      expect(await find({ DOI: `https://doi.org/${paper.DOI}` })).toMatchObject({
        criterion: "doi",
      });
      expect(await find({ DOI: undefined, extra: `PMID: 1\nDOI: ${paper.DOI}` })).toBeDefined();
    },
  );

  it.each(["10.1145/37853671", "110.1145/3785367", "10.1145/3785367.3785368", ""])(
    "does not find %j",
    async (doi) => {
      openInJabRef([{ ...byDoi, doi }]);
      expect(await find()).toBeUndefined();
    },
  );

  it("handles special characters", async () => {
    const doi = "10.1002/(SICI)1097-0258(19980815/30)17:15<1661::AID_SIM968>3.0.CO;2-2";
    openInJabRef([{ ...byDoi, doi: doi.replace("_", "\\_").toLowerCase() }]);
    expect(await find({ DOI: doi })).toMatchObject({ criterion: "doi" });
    expect(await find({ DOI: doi.replace("_", "x") })).toBeUndefined();
  });
});

describe("by title and authors", () => {
  it.each([
    ["without a DOI", { doi: undefined }],
    ["with another DOI", { doi: "10.48550/arXiv.2501.00001" }],
    [
      "with other case and punctuation",
      { title: `{${paper.title.toLowerCase()}}.`.replace(":", " --") },
    ],
    ["with other forms of the names", { author: "P. D. Parthasarathy and S. Joshi" }],
    ["with abridged authors", { author: "Parthasarathy, P D and others" }],
  ])("finds entries %s", async (_, fields) => {
    openInJabRef([unrelated, { ...entry, doi: undefined, ...fields }]);
    expect(await find()).toEqual({ key: entry.key, criterion: "title" });
    expect(await find({ DOI: undefined })).toEqual({ key: entry.key, criterion: "title" });
  });

  it.each([
    ["another title", { title: `${paper.title} Revisited` }],
    ["other authors", { author: "Parthasarathy, P D and Doe, Jane" }],
    ["another first author", { author: "Doe, Jane and others" }],
    ["similar names", { author: "Parthasarathy, P D and Joshington, S" }],
    ["no authors", { author: undefined }],
  ])("does not find entries with %s", async (_, fields) => {
    openInJabRef([{ ...entry, doi: undefined, ...fields }]);
    expect(await find()).toBeUndefined();
  });

  it("does not compare the title alone", async () => {
    openInJabRef([{ ...entry, doi: undefined }]);
    expect(await find({ creators: [] })).toBeUndefined();
  });

  it("ignores markup, quotes, brackets and accents", async () => {
    openInJabRef([
      {
        type: "article",
        key: "k",
        title: '"C++" [sic] em Maringa',
        author: "Silva, Marco Graciotto",
      },
    ]);
    const item = { title: "“<i>C++</i>” [sic] em Maringá", creators: [author("Graciotto Silva")] };
    expect(await find({ DOI: undefined, ...item })).toMatchObject({ key: "k" });
    item.creators = [author("Silva Jr.")];
    expect(await find({ DOI: undefined, ...item })).toMatchObject({ key: "k" });
  });
});

describe("entry type", () => {
  it("has to be the same", async () => {
    openInJabRef([{ ...entry, type: "misc" }]);
    expect(await find()).toBeUndefined();
    expect(await find({ DOI: undefined })).toBeUndefined();
    expect(await find({}, "misc")).toMatchObject({ criterion: "doi" });
  });

  it("finds the entry of the same type among others", async () => {
    openInJabRef([
      { ...entry, type: "misc", key: "preprint" },
      { ...entry, doi: undefined },
    ]);
    expect(await find()).toEqual({ key: entry.key, criterion: "title" });
  });

  it.each([
    ["inproceedings", "conference", true],
    ["report", "techreport", true],
    ["thesis", "mastersthesis", true],
    ["phdthesis", "thesis", true],
    ["phdthesis", "mastersthesis", false],
  ])("%s and %s are the same: %s", async (type, existing, isSame) => {
    openInJabRef([{ ...entry, type: existing }]);
    expect((await find({}, type)) !== undefined).toBe(isSame);
  });
});

describe("current library", () => {
  it("ignores other libraries", async () => {
    openInJabRef([unrelated], [entry]);
    expect(await find()).toBeUndefined();
    // Another paper with the same citation key
    openInJabRef(
      [{ ...unrelated, key: entry.key }, unrelated],
      [entry, { ...unrelated, key: "x" }],
    );
    expect(await find()).toBeUndefined();
  });

  it("finds the paper if other libraries use its key", async () => {
    openInJabRef([entry, unrelated], [{ ...unrelated, key: entry.key }]);
    expect(await find()).toMatchObject({ key: entry.key });
    openInJabRef([entry], [entry]);
    expect(await find()).toMatchObject({ key: entry.key });
  });

  it("finds entries without citation key", async () => {
    const withoutKey = { ...entry, key: undefined };
    openInJabRef([withoutKey, unrelated], [{ ...unrelated, key: "x" }]);
    expect(await find()).toEqual({ key: undefined, criterion: "doi" });
    openInJabRef([unrelated], [withoutKey, { ...unrelated, key: "x" }]);
    expect(await find()).toBeUndefined();
  });
});

it("returns only the duplicates of several items", async () => {
  openInJabRef([entry]);
  const other = { ...paper, title: "New", DOI: "10.1145/1" };
  const found = await findDuplicates([other, paper], BASE_URL, exportAs("article"));
  expect([...found.keys()]).toEqual([paper]);
});

it("treats items as new if JabRef cannot be asked", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fetch.mockRejectedValue(new TypeError("Failed to fetch"));
  expect(await find()).toBeUndefined();
  fetch.mockResolvedValue(new Response("", { status: 404 }));
  expect(await find()).toBeUndefined();
  expect(console.warn).toHaveBeenCalledTimes(2);
});

it("finds software by its name and first author", async () => {
  const software = {
    itemType: "computerProgram",
    title: "pytest-xflaky",
    DOI: undefined,
    creators: ["Ariede", "Newcomer", "others"].map((lastName) => ({
      lastName,
      creatorType: "programmer",
    })),
  };
  const existing = {
    type: "misc",
    key: "software:pytest-xflaky",
    title: "pytest-xflaky",
    author: "Caio Ariede",
  };
  openInJabRef([existing]);
  expect(await find(software, "misc")).toEqual({ key: existing.key, criterion: "title" });
  openInJabRef([{ ...existing, author: "Jane Doe" }]);
  expect(await find(software, "misc")).toBeUndefined();
});
