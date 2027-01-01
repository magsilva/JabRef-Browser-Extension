/**
 * Software is exported as `@misc{software:name, howpublished = software, ...}` in BibTeX.
 */

const PREFIX = "software:";

/** Returns the citation key of the software, e.g. "software:pytest-xflaky", or undefined. */
export function buildSoftwareKey({ title }) {
  const name = (title ?? "")
    // Names are often followed by a description, e.g. "ggplot2: Create Elegant Data Visualisations"
    .split(/:\s/)[0]
    // Archived repositories, e.g. "owner/name"
    .replace(/^[^\s/]+\/(?=[^\s/]+$)/, "")
    .normalize("NFD")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w.+-]/g, "");
  return name ? PREFIX + name : undefined;
}

/**
 * Adds `howpublished` to the software in the exported BibTeX. Its value is the name of a BibTeX
 * string, which the library can define. In BibLaTeX, software has its own entry type instead.
 */
export function addHowPublished(bibtex) {
  return bibtex.replace(
    new RegExp(`^@misc\\{${PREFIX}[^,\\s]+,\n`, "gm"),
    (start) => `${start}\thowpublished = software,\n`,
  );
}
