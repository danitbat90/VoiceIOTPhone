import { describe, expect, it } from "vitest";
import { buildQrPdf, jpegFromDataUrl, tableQrPdf } from "./qrPdf";

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);

describe("QR PDF export", () => {
  it("builds a downloadable PDF that names each table page", async () => {
    const pdf = await tableQrPdf(
      [{ title: "Table 4", svg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>" }],
      async () => ({ jpeg: JPEG, width: 32, height: 32 }),
    );
    const text = new TextDecoder().decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("Table 4");
    expect(text).toContain("/Filter /DCTDecode");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
  });

  it("rejects an empty sheet and a non-JPEG payload", () => {
    expect(() => buildQrPdf([])).toThrow(/at least one page/);
    expect(() => jpegFromDataUrl("data:image/png;base64,aaaa")).toThrow(/unexpected image/);
  });
});
