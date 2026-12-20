import QRCode from "qrcode";

/** SVG markup from the QR library. The guest URL is encoded in the graphic, not injected as HTML. */
export async function entryQrSvg(url: string): Promise<string> {
  const svg = await QRCode.toString(url, {
    type: "svg",
    // The printed symbol needs a full four-module quiet zone for reliable scanning.
    margin: 4,
    errorCorrectionLevel: "M",
    width: 280,
  });
  const trimmed = String(svg).trim();
  if (!trimmed.startsWith("<svg") || /<script/i.test(trimmed)) {
    throw new Error("QR renderer returned an unexpected document.");
  }
  return trimmed;
}
