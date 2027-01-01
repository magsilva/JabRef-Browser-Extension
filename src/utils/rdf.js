// The RDF library, which translators need to read the metadata embedded in pages.
// The order of the imports matters: the first one creates the library, the others extend it.
import "../../sources/zotero-translate/src/rdf/init.js";
import "../../sources/zotero-translate/src/rdf/uri.js";
import "../../sources/zotero-translate/src/rdf/term.js";
import "../../sources/zotero-translate/src/rdf/identity.js";
import "../../sources/zotero-translate/src/rdf/n3parser.js";
import "../../sources/zotero-translate/src/rdf/rdfparser.js";
import "../../sources/zotero-translate/src/rdf/serialize.js";
