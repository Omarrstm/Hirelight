import { describe, expect, it } from "vitest";
import { Document, Packer, Paragraph } from "docx";
import { CvFileError, MAX_CV_CHARS, detectCvKind, extractCvText } from "@/lib/cv/extract-text";
import { readFixture } from "./helpers";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof CvFileError ? e.code : "other";
  }
  return "none";
};

describe("detectCvKind (by bytes, not by name)", () => {
  it("recognises the PDF and DOCX fixtures", async () => {
    expect(detectCvKind(await readFixture("sample-cv.pdf"))).toBe("pdf");
    expect(detectCvKind(await readFixture("sample-cv.docx"))).toBe("docx");
  });
  it("rejects an executable renamed to .pdf", () => {
    expect(detectCvKind(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]))).toBeNull(); // "MZ" header
  });
  it("rejects a zip that isn't a Word document", () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("xl/workbook.xml")]);
    expect(detectCvKind(zip)).toBeNull();
  });
});

describe("extractCvText", () => {
  it("reads the sample PDF and DOCX", async () => {
    for (const [file, kind] of [["sample-cv.pdf", "pdf"], ["sample-cv.docx", "docx"]] as const) {
      const text = await extractCvText(await readFixture(file), kind);
      expect(text).toContain("Leyla Demir");
      expect(text).toContain("redesining the cache layer");
      expect(text).toContain("Go, PostgreSQL, Kafka");
    }
  });

  it("rejects an image-only (scanned) PDF with a clear error", async () => {
    const err = await extractCvText(await readFixture("scanned-cv.pdf"), "pdf").catch((e) => e);
    expect(err).toBeInstanceOf(CvFileError);
    expect(err.code).toBe("scanned_pdf");
    expect(err.message).toMatch(/looks like a scan/);
  });

  it("rejects a damaged file", async () => {
    const broken = new TextEncoder().encode("%PDF-1.7\nthis is not really a pdf");
    expect(await code(extractCvText(broken, "pdf"))).toBe("unreadable");
  });

  it("rejects a CV that is too long instead of truncating it", async () => {
    const para = "Responsible for many important and detailed things across several teams. ".repeat(20);
    const doc = new Document({ sections: [{ children: Array.from({ length: 40 }, () => new Paragraph(para)) }] });
    const bytes = new Uint8Array(await Packer.toBuffer(doc));
    expect(para.length * 40).toBeGreaterThan(MAX_CV_CHARS);
    expect(await code(extractCvText(bytes, "docx"))).toBe("too_long");
  });

  it("rejects files over 5 MB", async () => {
    expect(await code(extractCvText(new Uint8Array(5 * 1024 * 1024 + 1), "pdf"))).toBe("too_large");
  });
});
