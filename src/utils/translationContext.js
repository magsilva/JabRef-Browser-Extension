/**
 * Prepares Zotero for running web translators in a content script or the offscreen document.
 *
 * HTTP requests are sent by the background script, which has the necessary permissions.
 * The translated items are returned to the caller instead of being saved.
 */
export function setupTranslationContext() {
  Zotero.isInject = true;
  Zotero.COHTTP = {
    request: async (method, url, options = {}) => {
      const response = await browser.runtime.sendMessage({
        type: "COHTTP.request",
        method,
        url,
        options,
      });
      // From upstream: https://github.com/zotero/zotero-connectors/blob/ea060a0aa2fea1267049b5fc880e53aa6c915eeb/src/common/messages.js#L319-L337
      response.getAllResponseHeaders = () => response.responseHeaders;
      response.getResponseHeader = function (name) {
        let match = response.responseHeaders.match(new RegExp(`^${name}: (.*)$`, "mi"));
        return match ? match[1] : null;
      };
      let isArrayBuffer =
        Array.isArray(response.response) && response.responseType === "arraybuffer";
      if (isArrayBuffer) {
        response.response = await unpackArrayBuffer(response.response);
      } else {
        response.responseText = response.response;
      }
      return response;
    },
  };
  Zotero.Translate.ItemSaver.prototype.saveItems = async (jsonItems) => jsonItems;
}
