import { canRequestFromPage, requestFromPage } from "./pageRequest.js";

/**
 * Prepares Zotero for running web translators in a content script or the offscreen document.
 *
 * Requests to the site of the open page are sent by the page itself, since publishers reject them
 * otherwise. All others are sent by the background script, which has the necessary permissions.
 * The translated items are returned to the caller instead of being saved.
 */
export function setupTranslationContext() {
  Zotero.isInject = true;
  Zotero.COHTTP = {
    request: async (method, url, options = {}) => {
      if (canRequestFromPage(url, options)) {
        try {
          return await requestFromPage(method, url, options);
        } catch (e) {
          // No response, e.g., because of the page's security policy or a redirect to another site
          if (!(e instanceof TypeError)) throw e;
          console.debug(`JabRef: The page cannot request ${url}, using the background script`, e);
        }
      }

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
