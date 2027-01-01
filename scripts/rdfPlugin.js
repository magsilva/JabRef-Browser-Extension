const RDF_FILE = /\/zotero-translate\/src\/rdf\/\w+\.js$/;

/**
 * Lets Vite load Zotero's RDF library, whose files are either CommonJS modules or plain scripts that
 * share the global `$rdf`. They do not work as ES modules, since `var $rdf = require(...)` hides the
 * global even if it is never executed. Thus, always load them as plain scripts.
 */
export function rdfPlugin() {
  return {
    name: "zotero-rdf",
    enforce: "pre",
    transform(code, id) {
      if (!RDF_FILE.test(id.replaceAll("\\", "/"))) return;
      return {
        code: code
          .replaceAll("typeof module === 'object' && module.exports", "false")
          .replace("var $rdf = require(", "globalThis.$rdf = require("),
        map: null,
      };
    },
  };
}
