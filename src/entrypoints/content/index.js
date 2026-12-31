export default defineContentScript({
  // Set "registration" to runtime so this file isn't listed in manifest
  registration: "runtime",
  // Use an empty array for matches to prevent any host_permissions be added
  //  when using `registration: "runtime"`.
  matches: [],

  async main() {
    // The background script injects this script again after it was unloaded.
    // A second listener would import everything twice.
    if (globalThis.jabRefContentScriptStarted) return;
    globalThis.jabRefContentScriptStarted = true;
    console.debug("[contentScript] started");

    browser.runtime.onMessage.addListener(async (msg, _sender, _sendResponse) => {
      console.debug("[contentScript] received message: %o", msg);
      setupTranslationContext();

      if (!msg) return;
      const { url } = msg;

      if (msg.type === "fetchPdf") {
        // Leave PDFs on other sites to the background script
        return canRequestFromPage(url) ? fetchPdf(url) : undefined;
      }

      const translateEngine = await createTranslateEngine(url);

      if (msg.type === "detectTranslators") {
        const translatorsInfo = await translateEngine.detect();
        return {
          translatorsInfo,
        };
      }

      if (msg.type !== "runTranslators") return;

      const translators = msg.translatorsInfo.map((info) => {
        const path = info.path;
        if (!path) {
          throw new Error(`Translator ${info.label} is missing a path`);
        }
        const translator = new Zotero.Translator(info);
        // Zotero expects the path to be under `file`
        translator.file = {
          path: path,
        };
        return translator;
      });
      console.debug(
        "Content script received runTranslators message for url %o with translators %o",
        url,
        translators,
      );
      let result;
      try {
        result = await translateEngine.translate(document, translators);
      } catch (e) {
        // Firefox only passes on the message of real errors, but Zotero also throws strings and objects
        throw new Error(e?.message ?? String(e));
      }
      console.debug("Content script obtained translation result %o", result);
      await browser.runtime.sendMessage({ type: "offscreenResult", url, items: result.items });
    });
  },
});
