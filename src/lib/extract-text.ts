import "server-only";

/** Plain text from a document, for the Drive copy and for AI briefs. Never executes anything in the file. */
export async function extractText(bytes: Buffer, mime: string): Promise<string | null> {
  try {
    if (mime === "application/pdf") {
      const { extractText: pdf, getDocumentProxy } = await import("unpdf");
      const doc = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await pdf(doc, { mergePages: true });
      return String(text).trim() || null;
    }
    if (mime.includes("wordprocessingml")) {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.extractRawText({ buffer: bytes });
      return value.trim() || null;
    }
    if (mime.startsWith("text/")) return bytes.toString("utf8");
  } catch (e) {
    console.error("text extraction failed", e);
  }
  return null;
}
