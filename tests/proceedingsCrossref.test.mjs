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

  const sigcse = "56th ACM Technical Symposium on Computer Science Education";
  it("finds the proceedings of the first volume", async () => {
    const booktitle = `${sigcse} (SIGCSE 2025)`;
    const entry = { type: "proceedings", key: "proceedings:sigcse:2025", booktitle };
    const proceedingsTitle = `Proceedings of the ${sigcse} V. 1`;
    for (const year of ["2025", undefined]) {
      openInJabRef([{ ...entry, year }]);
      expect(await findKey({ proceedingsTitle, date: "2025-02-12" })).toBe(entry.key);
    }
    expect(await findKey({ proceedingsTitle, date: "2024-02-12" })).toBeUndefined();
  });

  it.each([
    ["V. 1", "", true],
    ["Volume 1", " V. 1", true],
    ["(Volume 1: Long Papers)", " (SIGCSE 2025)", true],
    ["", " (SIGCSE 2025), Part I", true],
    ["V. 2", " (SIGCSE 2025) Vol. 2", true],
    ["Part II", " V. 2 (SIGCSE 2025)", true],
    ["(Volume 2: Short Papers)", " (Volume 2: Short Papers)", true],
    ["V. 2", "", true],
    ["V. 2", " (SIGCSE 2025)", true],
    ["V. 2", " V. 1", false],
    ["V. 1", " V. 2", false],
    ["V. 1", " V. 12", false],
    ["", " V. 2", false],
    ["(Volume 2: Short Papers)", "", true],
    ["(Volume 2: Short Papers)", " (Volume 1: Long Papers)", false],
  ])("compares volumes: %j and %j", async (volume, other, isSame) => {
    openInJabRef([{ ...forge, title: `${sigcse}${other}` }]);
    const key = await findKey({ proceedingsTitle: `Proceedings of the ${sigcse} ${volume}` });
    expect(key).toBe(isSame ? forge.key : undefined);
  });

  it("prefers the entry of the volume over that of all volumes", async () => {
    const shared = { ...forge, key: "all", booktitle: sigcse };
    const proceedingsTitle = `Proceedings of the ${sigcse} V. 2`;
    for (const second of [
      { ...forge, key: "second", title: `${sigcse} V. 2` },
      { ...forge, key: "second", booktitle: sigcse, volume: "2" },
      { ...forge, key: "second", booktitle: sigcse, volume: "II" },
    ]) {
      openInJabRef([shared, second]);
      expect(await findKey({ proceedingsTitle })).toBe("second");
      expect(await findKey({ proceedingsTitle: `${sigcse} V. 1` })).toBe("all");
    }
  });

  it.each([
    ["V. 1", undefined, undefined, "1"],
    ["V. 2", undefined, undefined, "2"],
    ["Part II", undefined, undefined, "2"],
    ["V. 2", undefined, "1", "2"],
    ["V. 2", undefined, "2", undefined],
    ["Part II", "14002", undefined, "14002"],
    ["", undefined, undefined, undefined],
    ["", "3", undefined, "3"],
    ["", "3", "4", undefined],
  ])("sets the volume: %j, paper %s, proceedings %s", async (name, own, provided, expected) => {
    openInJabRef([{ ...forge, booktitle: sigcse, volume: provided }]);
    const item = { ...paper, proceedingsTitle: `${sigcse} ${name}`, volume: own };
    const { covered } = await find(item);
    expect(withoutProceedingsFields(item, covered).volume).toBe(expected);
  });

  it("compares the English booktitle", async () => {
    const english = "36th Brazilian Symposium on Computers in Education";
    const sbie = {
      type: "proceedings",
      key: "sbie:2025",
      title: "Anais do SBIE",
      booktitle: "Simpósio Brasileiro de Informática na Educação",
      "booktitle-en": english,
      year: "2025",
    };
    openInJabRef([sbie]);
    for (const [proceedingsTitle, date] of [
      [english, "2026"],
      [`Proceedings of the ${english} (SBIE 2025)`, "2025"],
      ["Brazilian Symposium on Computers in Education V. 2", "2025"],
    ]) {
      const entry = await find({ ...paper, proceedingsTitle, date });
      expect(entry?.key).toBe("sbie:2025");
      expect(entry.covered.booktitle).toBe(true);
    }
    for (const [proceedingsTitle, date] of [
      [`Proceedings of the ${english}`, "2024"],
      ["Proceedings of the 35th Brazilian Symposium on Computers in Education", "2025"],
      [`Companion Proceedings of the ${english}`, "2025"],
    ]) {
      expect(await findKey({ proceedingsTitle, date })).toBeUndefined();
    }

    openInJabRef([sbie, { ...sbie, key: "second", "booktitle-en": `${english} V. 2` }]);
    expect(await findKey({ proceedingsTitle: `Proceedings of the ${english} V. 2` })).toBe(
      "second",
    );

    // BibTeX papers keep their booktitle if they would not inherit one
    openInJabRef([{ ...sbie, booktitle: undefined }]);
    expect((await find({ ...paper, proceedingsTitle: english })).covered.booktitle).toBe(false);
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
    openInJabRef([forge]);
    expect(Object.values((await find()).covered)).toEqual(Array(4).fill(false));

    openInJabRef([
      {
        ...forge,
        booktitle: forge.title,
        publisher: "IEEE",
        location: "Ottawa, Canada",
        editor: "Doe, Jane",
        volume: "4",
      },
    ]);
    expect((await find()).covered).toEqual({
      booktitle: true,
      publisher: true,
      editor: true,
      volume: true,
    });
  });

  it("knows that only BibLaTeX uses the title as booktitle", async () => {
    openInJabRef([forge]);
    expect((await find(paper, "bibtex")).covered).toMatchObject({ booktitle: false });
    expect((await find(paper, "biblatex")).covered).toMatchObject({ booktitle: true });
  });
});

describe("withoutProceedingsFields", () => {
  it("removes covered fields and those of the proceedings, and leaves the item untouched", () => {
    const author = { lastName: "A", creatorType: "author" };
    const item = {
      ...paper,
      publisher: "ACM",
      place: "New York",
      ISBN: "1",
      ISSN: "2",
      series: "S",
      volume: "3",
      creators: [author, { lastName: "E", creatorType: "editor" }],
    };
    const copy = structuredClone(item);
    expect(withoutProceedingsFields(item, { booktitle: true, editor: true })).toEqual({
      itemType: "conferencePaper",
      title: paper.title,
      publisher: "ACM",
      volume: "3",
      creators: [author],
    });
    expect(item).toEqual(copy);
  });
});
