import { describe, expect, it } from "vitest";

import { assignCitationKeys, buildCitationKey } from "../src/utils/citationKey.js";

const author = (firstName, lastName, creatorType = "author") => ({
  firstName,
  lastName,
  creatorType,
});
const ada = author("Ada", "Lovelace");
const alan = author("Alan", "Turing");
const grace = author("Grace", "Hopper");

const keyOf = (creators, date = "2026-02-01") => buildCitationKey({ creators, date });

describe("citation key", () => {
  it("depends on the number of authors", () => {
    expect(keyOf([ada])).toBe("Ada.Lovelace:2026");
    expect(keyOf([ada, alan])).toBe("Ada.Lovelace-Alan.Turing:2026");
    expect(keyOf([ada, alan, grace])).toBe("Ada.Lovelace-etal:2026");
    expect(keyOf([ada, alan, grace, alan])).toBe("Ada.Lovelace-etal:2026");
  });

  it.each([
    ["Marco Aurélio", "Graciotto Silva", "Marco.GraciottoSilva:2026"],
    ["José", "Gonçalves", "Jose.Goncalves:2026"],
    ["J.K.", "van der Berg, Jr.", "J.vanderBerg:2026"],
    ["Jean-Pierre", "O'Neill", "Jean-Pierre.ONeill:2026"],
    ["Łukasz", "Größe", "Lukasz.Grosse:2026"],
    ["", "World Health Organization", "WorldHealthOrganization:2026"],
  ])("cleans the name %s %s", (firstName, lastName, key) => {
    expect(keyOf([author(firstName, lastName)])).toBe(key);
  });

  it("uses the whole name of organizations", () => {
    expect(keyOf([{ lastName: "ACM", creatorType: "author" }, alan])).toBe("ACM-Alan.Turing:2026");
  });

  it("only counts authors", () => {
    const editor = author("Grace", "Hopper", "editor");
    expect(keyOf([ada, editor, author("A", "B", "translator")])).toBe("Ada.Lovelace:2026");
    expect(keyOf([editor])).toBe("Grace.Hopper:2026");
    expect(keyOf([author("Ada", "Lovelace", "inventor")])).toBe("Ada.Lovelace:2026");
  });

  it.each(["2026", "February 2026", "02/01/2026", "2026-02-01T10:00:00Z"])(
    "finds the year in %s",
    (date) => expect(keyOf([ada], date)).toBe("Ada.Lovelace:2026"),
  );

  it("is not generated without authors or year", () => {
    expect(keyOf([])).toBeUndefined();
    expect(keyOf([ada], "")).toBeUndefined();
    expect(buildCitationKey({})).toBeUndefined();
  });

  it("is unique among the items imported together", () => {
    const items = Array.from({ length: 4 }, () => ({ creators: [ada], date: "2026" }));
    items[3].creators = [alan];
    assignCitationKeys(items);
    expect(items.map(({ citationKey }) => citationKey)).toEqual([
      "Ada.Lovelace:2026",
      "Ada.Lovelace:2026a",
      "Ada.Lovelace:2026b",
      "Alan.Turing:2026",
    ]);
  });

  it("replaces the key given by the website", () => {
    const item = {
      creators: [ada],
      date: "2026",
      citationKey: "x",
      extra: "Citation Key: x\nA: b",
    };
    assignCitationKeys([item]);
    expect(item).toMatchObject({ citationKey: "Ada.Lovelace:2026", extra: "A: b" });
  });
});
