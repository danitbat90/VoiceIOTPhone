import { describe, expect, it } from "vitest";
import { buildQrPdf, jpegFromDataUrl, tableQrPdf, tableQrSheetSvg } from "./qrPdf";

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

  it("renders localized titles on the sheet image and scales QR without stretching", async () => {
    const titles = ["שולחן 12", "الطاولة 13"];
    const calls: string[] = [];
    const pdf = await tableQrPdf(titles.map((title) => ({ title, svg: "<svg></svg>" })), async (_svg, size, title) => {
      expect(size).toBe(1024);
      calls.push(title ?? "");
      return { jpeg: JPEG, width: 1000, height: 1160, titleEmbedded: true };
    });
    const text = new TextDecoder().decode(pdf);
    expect(calls).toEqual(titles);
    expect(text).toContain("/Count 2");
    expect(text).toContain("q 360 0 0 417.6");
    expect(text).not.toContain(" Tj ET");
    expect(() => buildQrPdf([{ title: titles[0], jpeg: JPEG, width: 32, height: 32 }])).toThrow(/localized/);
  });

  it("declares exact content stream byte lengths and cross-reference offsets", () => {
    const pdf = buildQrPdf([{ title: "Table (4)\\A", jpeg: JPEG, width: 32, height: 32 }]);
    // Latin-1 preserves the one-byte offset of the JPEG bytes in the complete file.
    const text = Array.from(pdf, (byte) => String.fromCharCode(byte)).join("");
    for (const match of text.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) {
      expect(match[2].length).toBe(Number(match[1]));
    }
    const xref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    expect(text).toContain("Table \\(4\\)\\\\A");
  });

  it("gives every bulk SVG table label and QR a visible row and escapes label markup", () => {
    const qr = '<svg width="280" height="280"></svg>';
    const sheet = tableQrSheetSvg([{ title: "Table <1> & 2", svg: qr }, { title: "שולחן 3", svg: qr }]);
    expect(sheet).toContain('viewBox="0 0 320 680"');
    expect(sheet).toContain("Table &lt;1&gt; &amp; 2");
    expect(sheet).toContain('direction="rtl"');
    expect(sheet).toContain('translate(0 340)');
    expect(sheet.match(/translate\(20 48\)/g)).toHaveLength(2);
    expect(() => tableQrSheetSvg([])).toThrow(/at least one/);
  });
});
