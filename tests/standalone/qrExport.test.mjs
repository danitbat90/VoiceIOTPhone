import assert from "node:assert/strict";
import test from "node:test";
import { buildQrPdf, tableQrPdf, tableQrSheetSvg, rasterizeSvgJpeg } from "../../apps/manager-console/src/qrPdf.ts";

const jpeg = Uint8Array.of(255, 216, 255, 217);
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="280"></svg>';

test("localized titles are passed to the renderer and multiple PDFs preserve QR aspect ratio and stream offsets", async () => {
  const titles = ["שולחן 12", "الطاولة 13"];
  const calls = [];
  const pdf = await tableQrPdf(titles.map(title => ({ title, svg })), async (_svg, size, title) => {
    assert.equal(size, 1024);
    calls.push(title);
    return { jpeg, width: 1000, height: 1160, titleEmbedded: true };
  });
  const bytes = Buffer.from(pdf).toString("latin1");
  assert.deepEqual(calls, titles);
  assert.match(bytes, /\/Count 2/);
  assert.match(bytes, /q 360 0 0 417\.6/);
  assert.doesNotMatch(bytes, / Tj ET/);
  for (const match of bytes.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) {
    assert.equal(match[2].length, Number(match[1]));
  }
  const xref = Number(/startxref\n(\d+)/.exec(bytes)[1]);
  assert.equal(bytes.slice(xref, xref + 4), "xref");
  assert.throws(() => buildQrPdf([{ title: titles[0], jpeg, width: 32, height: 32 }]), /localized/);
});

test("browser rasterizer draws an RTL title above the square QR and releases its blob URL", async () => {
  const savedImage = globalThis.Image;
  const savedDocument = globalThis.document;
  const savedCreate = URL.createObjectURL;
  const savedRevoke = URL.revokeObjectURL;
  const calls = [];
  const ctx = {
    fillRect(...args) { calls.push(["background", ...args]); },
    fillText(...args) { calls.push(["text", this.direction, ...args]); },
    drawImage(_img, ...args) { calls.push(["image", ...args]); },
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/jpeg;base64,/9j/2Q==" };
  globalThis.Image = class { set src(_value) { queueMicrotask(() => this.onload()); } };
  globalThis.document = { createElement: () => canvas };
  URL.createObjectURL = () => "blob:synthetic-test";
  URL.revokeObjectURL = (url) => calls.push(["revoke", url]);
  try {
    const row = await rasterizeSvgJpeg(svg, 1000, "שולחן 12");
    assert.equal(row.width, 1000);
    assert.equal(row.height, 1160);
    assert.equal(row.titleEmbedded, true);
    assert.deepEqual(calls, [
      ["background", 0, 0, 1000, 1160],
      ["text", "rtl", "שולחן 12", 500, 80, 880],
      ["image", 0, 160, 1000, 1000],
      ["revoke", "blob:synthetic-test"],
    ]);
  } finally {
    globalThis.Image = savedImage;
    globalThis.document = savedDocument;
    URL.createObjectURL = savedCreate;
    URL.revokeObjectURL = savedRevoke;
  }
});

test("bulk SVG has full bounds, separated label and QR rows, and safe XML labels", () => {
  const sheet = tableQrSheetSvg([{ title: "Table <1> & 2", svg }, { title: "שולחן 3", svg }]);
  assert.match(sheet, /viewBox="0 0 320 680"/);
  assert.match(sheet, /Table &lt;1&gt; &amp; 2/);
  assert.match(sheet, /direction="rtl"/);
  assert.match(sheet, /translate\(0 340\)/);
  assert.equal(sheet.match(/translate\(20 48\)/g).length, 2);
  assert.throws(() => tableQrSheetSvg([]), /at least one/);
});
