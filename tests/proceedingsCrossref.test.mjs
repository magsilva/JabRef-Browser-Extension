import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  findProceedingsEntry,
  withoutProceedingsFields,
} from "../src/utils/proceedingsCrossref.js";
import { BASE_URL, openInJabRef } from "./jabrefMock.mjs";

const paper = {
  itemType: "conferencePaper",
  title: "A Paper",
  proceedingsTitle:
    "2nd International Conference on AI Foundation Models and Software Engineering (Forge 2025)",
  date: "2025-04-27",
};
const forge = {
  type: "proceedings",
  key: "forge:2025",
  title: "International Conference on AI Foundation Models and Software Engineering",
  year: "2025",
};

const find = (item = paper, mode = "bibtex") => findProceedingsEntry(item, mode, BASE_URL);
const findKey = async (fields, mode) => (await find({ ...paper, ...fields }, mode))?.key;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("findProceedingsEntry", () => {
  it("finds the example by title and year", async () => {
    openInJabRef([{ ...forge, key: "forge:2024", year: "2024" }, forge]);
    expect(await findKey()).toBe("forge:2025");
  });

  it("requires the same year when comparing titles", async () => {
    openInJabRef([{ ...forge, year: "2024" }]);
    expect(await find()).toBeNull();
    openInJabRef([{ ...forge, year: undefined }]);
    expect(await find()).toBeNull();
    openInJabRef([{ ...forge, year: undefined, date: "2025-04" }]);
    expect(await findKey()).toBe("forge:2025");
  });

  it("prefers the booktitle over title and year", async () => {
    const byBooktitle = {
      type: "proceedings",
      key: "booktitle",
      title: "FORGE",
      booktitle: paper.proceedingsTitle,
    };
    openInJabRef([forge, byBooktitle]);
    expect(await findKey()).toBe("booktitle");
    openInJabRef([forge, { ...forge, key: "similar", title: "FORGE", booktitle: forge.title }]);
    expect(await findKey()).toBe("similar");
  });

  it("does not link to another year if the booktitle is the same each year", async () => {
    const booktitle = forge.title;
    openInJabRef([{ ...forge, booktitle, year: "2024" }]);
    expect(await findKey({ proceedingsTitle: booktitle })).toBeUndefined();
    openInJabRef([{ ...forge, booktitle, year: undefined }]);
    expect(await findKey({ proceedingsTitle: booktitle })).toBe(forge.key);
  });

  const icse = "International Conference on Software Engineering";
  it.each([
    ["Proceedings of the 47th International Conference on Software Engineering", icse],
    ["2025 IEEE/ACM 47th International Conference on Software Engineering (ICSE)", icse],
    [
      "Proceedings of the IEEE/ACM Forty-Seventh International Conference on Software Engineering",
      icse,
    ],
    ["ICSE '25: Proceedings of the 47th International Conference on Software Engineering", icse],
    ["International Conference on Software Engineering, ICSE 2025", icse],
    ["International Conference on Software Engineering 2025. Proceedings", icse],
    [icse, "Proceedings of the 47th International Conference on Software Engineering (ICSE 2025)"],
    [
      "47th International Conference on Software Engineering",
      "ICSE '25: Proceedings of the Forty-seventh ACM/IEEE International Conference on Software Engineering",
    ],
    [
      "Proceedings of the 33rd ACM SIGSOFT International Conference on the Foundations of Software Engineering",
      "International Conference on Foundations of Software Engineering",
    ],
    [
      "39th AAAI Conference on Artificial Intelligence",
      "AAAI Conference on Artificial Intelligence",
    ],
    ["39th AAAI Conference on Artificial Intelligence", "Conference on Artificial Intelligence"],
    ["Proceedings of the 33rd ACM Multimedia", "Proceedings of the 33rd ACM Multimedia"],
    ["Computer Vision – ECCV 2025", "Computer Vision - ECCV 2025"],
    [
      "Simpósio Brasileiro de Engenharia de Software",
      "Simposio Brasileiro de Engenharia de Software",
    ],
  ])("recognises %s as %s", async (proceedingsTitle, title) => {
    openInJabRef([{ ...forge, title }]);
    expect(await findKey({ proceedingsTitle })).toBe(forge.key);
  });

  it.each([
    [`47th ${icse}`, `46th ${icse}`],
    [`2025 IEEE/ACM 47th ${icse}`, `${icse} 2024`],
    [`47th ${icse}`, "International Conference on Software"],
    [`47th ${icse}`, "Software Engineering"],
    ["19th European Conference on Software Architecture", "Conference on Software Architecture"],
    [`47th ${icse} (ICSE)`, `${icse} (ICSEW)`],
    [`47th ${icse}`, `${icse} (Companion)`],
    [`47th ${icse}: Companion Proceedings (ICSE-Companion)`, icse],
    [`Companion Proceedings of the 47th ${icse}`, icse],
    [`47th ${icse}: Software Engineering in Practice (ICSE-SEIP)`, icse],
    ["Proceedings of the IEEE Conference on Testing", "ACM Conference on Testing"],
    ["Computer Vision – ECCV 2025", "Computer Vision – ACCV 2025"],
    ["Proceedings of the 33rd ACM Multimedia", "Multimedia"],
  ])("distinguishes %s from %s", async (proceedingsTitle, title) => {
    openInJabRef([{ ...forge, title }]);
    expect(await findKey({ proceedingsTitle })).toBeUndefined();
  });

  it("only considers proceedings, and does not choose between equally good matches", async () => {
    openInJabRef([{ ...forge, type: "book" }]);
    expect(await find()).toBeNull();
    openInJabRef([forge, { ...forge, key: "duplicate" }]);
    expect(await find()).toBeNull();
  });

  it("ignores matches in other libraries", async () => {
    openInJabRef([], [forge]);
    expect(await find()).toBeNull();
  });

  it("does nothing without booktitle", async () => {
    expect(await findKey({ proceedingsTitle: undefined })).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports what the proceedings provide", async () => {
    const item = {
      ...paper,
      ISBN: "979-8-4007-1111-1",
      series: "FORGE '25",
      volume: "3",
    };
    openInJabRef([forge]);
    expect(Object.values((await find(item)).covered)).toEqual(Array(8).fill(false));

    openInJabRef([
      {
        ...forge,
        booktitle: forge.title,
        publisher: "IEEE",
        location: "Ottawa, Canada",
        editor: "Doe, Jane",
        isbn: "9798400711111",
        series: "Forge '25",
        volume: "4",
      },
    ]);
    expect((await find(item)).covered).toEqual({
      booktitle: true,
      publisher: true,
      place: false,
      editor: true,
      isbn: true,
      issn: false,
      series: true,
      volume: false,
    });
  });

  it("knows that only BibLaTeX uses the title as booktitle and address as location", async () => {
    openInJabRef([{ ...forge, location: "Ottawa" }]);
    expect((await find(paper, "bibtex")).covered).toMatchObject({ booktitle: false, place: false });
    expect((await find(paper, "biblatex")).covered).toMatchObject({ booktitle: true, place: true });
  });
});

describe("withoutProceedingsFields", () => {
  it("removes only covered fields and leaves the item untouched", () => {
    const author = { lastName: "A", creatorType: "author" };
    const item = {
      ...paper,
      publisher: "ACM",
      place: "New York",
      ISBN: "1",
      creators: [author, { lastName: "E", creatorType: "editor" }],
    };
    const copy = structuredClone(item);
    expect(withoutProceedingsFields(item, { booktitle: true, place: true, editor: true })).toEqual({
      itemType: "conferencePaper",
      title: paper.title,
      date: paper.date,
      publisher: "ACM",
      ISBN: "1",
      creators: [author],
    });
    expect(item).toEqual(copy);
  });
});
