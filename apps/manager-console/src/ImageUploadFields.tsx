import { useState } from "react";

const MAX_IMAGE_CHARS = 40_000;
const FILE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Decode and re-encode a raster file locally. No external service or URL is needed. */
export async function encodeOwnerImage(file: File): Promise<string> {
  if (!FILE_TYPES.has(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Select a JPEG, PNG or WebP image smaller than 10 MB.");
  }
  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > 24_000_000) {
      throw new Error("Image dimensions are too large.");
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image processing is unavailable.");
    for (const maxEdge of [480, 400, 320, 256, 192, 128]) {
      const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      // PNG first retains transparency for logos. Modern WebP compresses
      // photos considerably; if unsupported the fallback PNG can be resized.
      for (const candidate of [canvas.toDataURL("image/png"), canvas.toDataURL("image/webp", 0.72), canvas.toDataURL("image/webp", 0.48)]) {
        if (/^data:image\/(png|webp);base64,/.test(candidate) && candidate.length <= MAX_IMAGE_CHARS) return candidate;
      }
    }
    throw new Error("The image could not be resized. Try a smaller file.");
  } finally { image.close(); }
}

export async function imageValueFromForm(data: FormData, name: string, existing = ""): Promise<string> {
  const file = data.get(`${name}File`);
  if (file && typeof file !== "string" && file.size > 0) return encodeOwnerImage(file);
  const url = String(data.get(name) ?? "").trim();
  if (url) return url;
  if (existing.startsWith("data:image/") && data.get(`${name}Remove`) !== "on") return existing;
  return "";
}

const COPY = {
  he: { address: "כתובת תמונה (אופציונלי)", file: "העלאת תמונה", remove: "הסרת התמונה הקיימת", hint: "JPEG, PNG או WebP עד 10 MB. התמונה תוקטן אוטומטית." },
  en: { address: "Image address (optional)", file: "Upload image", remove: "Remove current image", hint: "JPEG, PNG or WebP up to 10 MB. The image is resized automatically." },
  ru: { address: "Адрес изображения (необязательно)", file: "Загрузить изображение", remove: "Удалить текущее изображение", hint: "JPEG, PNG или WebP до 10 МБ. Размер уменьшается автоматически." },
  ar: { address: "عنوان الصورة (اختياري)", file: "رفع صورة", remove: "إزالة الصورة الحالية", hint: "JPEG أو PNG أو WebP حتى 10 ميغابايت. يتم تصغير الصورة تلقائياً." },
  es: { address: "Dirección de imagen (opcional)", file: "Subir imagen", remove: "Quitar la imagen actual", hint: "JPEG, PNG o WebP hasta 10 MB. La imagen se reduce automáticamente." },
  fr: { address: "Adresse de l’image (facultatif)", file: "Importer une image", remove: "Supprimer l’image actuelle", hint: "JPEG, PNG ou WebP jusqu’à 10 Mo. L’image est redimensionnée automatiquement." },
} as const;

export function ImageUploadFields({ name, current = "", locale, disabled }: {
  name: string; current?: string; locale: string; disabled?: boolean;
}) {
  const copy = COPY[locale as keyof typeof COPY] ?? COPY.en;
  const [hasFile, setHasFile] = useState(false);
  const inline = current.startsWith("data:image/");
  return (
    <div className="field">
      {current ? <img className="menu-dish-thumb" src={current} alt="" referrerPolicy="no-referrer" /> : null}
      <label className="field">
        <span>{copy.address}</span>
        <input name={name} type="url" defaultValue={inline ? "" : current} placeholder="https://..." disabled={disabled || hasFile} />
      </label>
      <label className="field">
        <span>{copy.file}</span>
        <input type="file" name={`${name}File`} accept="image/jpeg,image/png,image/webp" disabled={disabled}
          onChange={(event) => setHasFile(Boolean(event.target.files?.length))} />
      </label>
      <span className="muted-copy">{copy.hint}</span>
      {inline ? <label className="checkbox-field">
        <input name={`${name}Remove`} type="checkbox" disabled={disabled || hasFile} />{copy.remove}
      </label> : null}
    </div>
  );
}
