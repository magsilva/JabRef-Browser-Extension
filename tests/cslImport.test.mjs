import { beforeAll, describe, expect, it, vi } from "vitest";

import { csl } from "../src/utils/cslMappings.json";

beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: {} });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  await import("../src/utils/setupZotero.js");
});

function convert(cslItem) {
  const item = { creators: [] };
  Zotero.Utilities.Item.itemFromCSLJSON(item, cslItem);
  return item;
}

describe("ZU.itemFromCSLJSON", () => {
  it("converts an article as provided by the ACM Digital Library", () => {
    expect(
      convert({
        type: "article-journal",
        title: "Accessibility Education",
        "container-title": "ACM Trans. Comput. Educ.",
        ISSN: "1946-6226",
        issued: { "date-parts": [[2026, 2, 1]] },
        author: [{ family: "Joshi", given: "Swaroop" }],
      }),
    ).toMatchObject({
      itemType: "journalArticle",
      title: "Accessibility Education",
      publicationTitle: "ACM Trans. Comput. Educ.",
      ISSN: "1946-6226",
      date: "February 1, 2026",
      creators: [{ lastName: "Joshi", firstName: "Swaroop", creatorType: "author" }],
    });
  });

  it.each(Object.keys(csl.types))("supports the type %s with all fields", (type) => {
    const texts = Object.keys(csl.fields.text).map((field) => [field, "1"]);
    const dates = Object.keys(csl.fields.date).map((field) => [
      field,
      { "date-parts": [[2026, 2, 1]] },
    ]);
    const names = Object.values(csl.names).map((name) => [name, [{ family: "Doe", given: "J" }]]);
    const item = convert({ type, ...Object.fromEntries([...texts, ...dates, ...names]) });
    // Some fields refine the type, e.g. a book with a version is a computer program
    expect(Zotero.ItemTypes.getID(item.itemType)).toBeTruthy();
    expect(item.title).toBe("1");
  });
});
