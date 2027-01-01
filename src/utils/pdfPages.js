/** Returns the number of pages of a PDF, which is given as ArrayBuffer. */
export async function countPdfPages(data) {
  // Only loaded if needed, because the library is large. It finds its worker in the global scope,
  // and then runs it right here.
  const [{ getDocument, VerbosityLevel }] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.min.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
  ]);
  const loading = getDocument({ data, verbosity: VerbosityLevel.ERRORS });
  try {
    return (await loading.promise).numPages;
  } finally {
    await loading.destroy();
  }
}

export async function countPdfPagesOfBlobUrl(blobUrl) {
  return countPdfPages(await (await fetch(blobUrl)).arrayBuffer());
}
