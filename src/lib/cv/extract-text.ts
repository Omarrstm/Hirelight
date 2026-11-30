import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

export const MAX_CV_BYTES = 5 * 1024 * 1024; // matches the "cvs" bucket limit
export const MAX_CV_CHARS = 40_000; // ~10+ pages of text; longer is rejected, never truncated
const MIN_TEXT_CHARS = 150; // non-whitespace characters for a whole CV
const MIN_CHARS_PER_PAGE = 40;

export type CvKind = "pdf" | "docx";
export const CV_MIME: Record<CvKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export type CvFileErrorCode = "unsupported_type" | "too_large" | "scanned_pdf" | "too_long" | "unreadable";

export class CvFileError extends Error {
  constructor(
    public code: CvFileErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CvFileError";
  }
}

export const CV_FILE_MESSAGES: Record<CvFileErrorCode, string> = {
  unsupported_type: "Upload a PDF or Word (.docx) file up to 5 MB.",
  too_large: "Upload a PDF or Word (.docx) file up to 5 MB.",
  scanned_pdf:
    "This file looks like a scan, so there's no text we can read. Export your CV from Word or Google Docs as a PDF, or upload the .docx.",
  too_long: "This CV is longer than we can read in one go. Upload a shorter version (a few pages).",
  unreadable: "We couldn't open this file. It may be damaged or password-protected. Try saving it again and re-uploading.",
};

const fileError = (code: CvFileErrorCode) => new CvFileError(code, CV_FILE_MESSAGES[code]);

/** Identify the file by its bytes, not its name or the browser-supplied MIME type. */
export function detectCvKind(bytes: Uint8Array): CvKind | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (head.includes("%PDF-")) return "pdf";
  // DOCX = zip (PK\x03\x04) containing word/document.xml. Zip entry names are stored
  // uncompressed, so the name is visible in the raw bytes.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const all = new TextDecoder("latin1").decode(bytes);
    if (all.includes("word/document.xml")) return "docx";
  }
  return null;
}

const nonSpaceLength = (s: string) => s.replace(/\s/g, "").length;

export async function extractCvText(bytes: Uint8Array, kind: CvKind): Promise<string> {
  if (bytes.byteLength > MAX_CV_BYTES) throw fileError("too_large");

  let text: string;
  let pages = 1;
  try {
    if (kind === "pdf") {
      // pdf.js may detach the buffer it's given; pass a copy so callers keep theirs.
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const out = await extractText(pdf, { mergePages: true });
      text = out.text;
      pages = Math.max(1, out.totalPages);
    } else {
      const out = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      text = out.value;
    }
  } catch {
    throw fileError("unreadable");
  }

  text =text.replace(/\u0000/g, "").replace(/\r\n?/g, "\n").trim();
  const chars = nonSpaceLength(text);

  // Image-only PDFs (scans, photos) have no or almost no text layer.
  if (chars < MIN_TEXT_CHARS || (kind === "pdf" && chars / pages < MIN_CHARS_PER_PAGE)) {
    throw fileError("scanned_pdf"); // a .docx that only holds an image of a CV lands here too
  }
  if (text.length > MAX_CV_CHARS) throw fileError("too_long");
  return text;
}
