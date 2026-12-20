/** Minimal PDF writer for table QR sheets. JPEG pages keep the file self-contained. */

export interface QrPdfPage {
  title: string;
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** When true the localized table name is already drawn onto the page image. */
  titleEmbedded?: boolean;
}

function ascii(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function pdfEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)").replace(/[\r\n]/g, " ");
}

export function jpegFromDataUrl(dataUrl: string): Uint8Array {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error("QR PDF renderer returned an unexpected image.");
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("QR PDF renderer returned an unexpected image.");
  }
  return bytes;
}

export async function rasterizeSvgJpeg(svg: string, size = 1024, title = ""): Promise<Omit<QrPdfPage, "title">> {
  const trimmed = svg.trim();
  if (!trimmed.startsWith("<svg") || /<script/i.test(trimmed)) {
    throw new Error("QR renderer returned an unexpected document.");
  }
  const blob = new Blob([trimmed], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const node = new Image();
      node.onload = () => resolve(node);
      node.onerror = () => reject(new Error("QR image could not be drawn."));
      node.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    const titleHeight = title ? Math.ceil(size * 0.16) : 0;
    canvas.height = size + titleHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("QR image could not be drawn.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (title) {
      // Browser text rendering supports Hebrew, Arabic and other localized labels.
      // Standard PDF Helvetica does not contain these glyphs.
      context.fillStyle = "#111111";
      context.font = `600 ${Math.round(size * 0.065)}px Arial, sans-serif`;
      context.direction = /[\u0590-\u08ff]/.test(title) ? "rtl" : "ltr";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(title, size / 2, titleHeight / 2, size * 0.88);
    }
    context.drawImage(image, 0, titleHeight, size, size);
    return {
      jpeg: jpegFromDataUrl(canvas.toDataURL("image/jpeg", 0.98)),
      width: canvas.width,
      height: canvas.height,
      titleEmbedded: Boolean(title),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function buildQrPdf(pages: QrPdfPage[]): Uint8Array {
  if (!pages.length) throw new Error("A QR PDF needs at least one page.");
  const objects: Uint8Array[] = [];
  const offsets: number[] = [0];
  const add = (body: Uint8Array) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = add(ascii(""));
  const pagesId = add(ascii(""));
  const pageIds: number[] = [];

  for (const page of pages) {
    if (!page.jpeg.length || page.width < 1 || page.height < 1) throw new Error("QR PDF page is incomplete.");
    const imageId = add(concat([
      ascii(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`),
      page.jpeg,
      ascii("\nendstream"),
    ]));
    // Keep the QR square after including the title in the raster image.
    const imageWidth = 360;
    const imageHeight = imageWidth * page.height / page.width;
    const imageX = (595 - imageWidth) / 2;
    const imageY = (842 - imageHeight) / 2;
    if (!page.titleEmbedded && /[^\x20-\x7e]/.test(page.title)) {
      throw new Error("A localized QR PDF title must be rasterized.");
    }
    const text = page.titleEmbedded ? "" : `BT /F1 18 Tf 72 760 Td (${pdfEscape(page.title)}) Tj ET\n`;
    const content = ascii(`${text}q ${imageWidth} 0 0 ${imageHeight} ${imageX} ${imageY} cm /Im0 Do Q`);
    const contentId = add(concat([
      ascii(`<< /Length ${content.byteLength} >>\nstream\n`),
      content,
      ascii("\nendstream"),
    ]));
    const fontId = add(ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"));
    pageIds.push(add(ascii(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /XObject << /Im0 ${imageId} 0 R >> /Font << /F1 ${fontId} 0 R >> >> >>`,
    )));
  }

  objects[catalogId - 1] = ascii(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  objects[pagesId - 1] = ascii(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);

  const header = ascii("%PDF-1.4\n");
  const chunks: Uint8Array[] = [header];
  let cursor = header.length;
  objects.forEach((body, index) => {
    offsets.push(cursor);
    const prefix = ascii(`${index + 1} 0 obj\n`);
    const suffix = ascii("\nendobj\n");
    chunks.push(prefix, body, suffix);
    cursor += prefix.length + body.length + suffix.length;
  });
  const xrefStart = cursor;
  const xref = [`xref`, `0 ${objects.length + 1}`, "0000000000 65535 f "];
  for (let index = 1; index <= objects.length; index += 1) {
    xref.push(`${String(offsets[index]).padStart(10, "0")} 00000 n `);
  }
  const trailer = ascii(`${xref.join("\n")}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
  chunks.push(trailer);
  return concat(chunks);
}

export function downloadBytes(filename: string, bytes: Uint8Array, type: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function xmlText(value: string): string {
  return [...value].filter((ch) => {
    const code = ch.charCodeAt(0);
    return code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20;
  }).join("")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Combine generated 280px table QR symbols into one printable, labeled SVG. */
export function tableQrSheetSvg(pages: Array<{ title: string; svg: string }>): string {
  if (!pages.length) throw new Error("A QR sheet needs at least one table.");
  const rowHeight = 340;
  const rows = pages.map(({ title, svg }, index) => {
    const qr = svg.trim();
    if (!qr.startsWith("<svg") || /<script/i.test(qr)) throw new Error("QR renderer returned an unexpected document.");
    const direction = /[\u0590-\u08ff]/.test(title) ? "rtl" : "ltr";
    return `<g transform="translate(0 ${index * rowHeight})"><text x="160" y="28" direction="${direction}" unicode-bidi="embed" text-anchor="middle" font-family="Arial, sans-serif" font-size="18">${xmlText(title)}</text><g transform="translate(20 48)">${qr}</g></g>`;
  });
  const height = rowHeight * pages.length;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="${height}" viewBox="0 0 320 ${height}"><rect width="320" height="${height}" fill="white"/>${rows.join("")}</svg>`;
}

export async function tableQrPdf(pages: Array<{ title: string; svg: string }>, rasterize = rasterizeSvgJpeg): Promise<Uint8Array> {
  const rendered = await Promise.all(pages.map(async (page) => {
    const image = await rasterize(page.svg, 1024, page.title);
    return { title: page.title, ...image };
  }));
  return buildQrPdf(rendered);
}
