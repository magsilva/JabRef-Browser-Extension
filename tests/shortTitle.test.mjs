import { beforeAll, describe, expect, it, vi } from "vitest";

beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: {} });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  await import("../src/utils/setupZotero.js");
});

/** Completes an item like a web translator does, and returns the item that would be saved. */
function complete(fields) {
  const translate = new Zotero.Translate.Web();
  translate.translator = [{ label: "Test" }];
  translate._libraryID = false;
  translate.newItems = [];
  const item = { itemType: "journalArticle", creators: [], attachments: [], tags: [], ...fields };
  translate.Sandbox._itemDone(translate, item);
  expect(translate.newItems).toHaveLength(1);
  return translate.newItems[0];
}

describe("short title", () => {
  it.each([
    "Accessibility Education for Software Engineers: Evaluating the Impact of Game-Based Learning",
    "Do Developers Read Documentation? An Empirical Study",
  ])("is not derived from the title: %s", (title) => {
    const item = complete({ title });
    expect(item.title).toBe(title);
    expect(item).not.toHaveProperty("shortTitle");
  });

  it("is kept if the website provides it", () => {
    const item = complete({ title: "Accessibility Education: A Study", shortTitle: "AccEd" });
    expect(item.shortTitle).toBe("AccEd");
  });
});
