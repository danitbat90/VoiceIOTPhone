/**
 * Guest-declared allergen ids. These are the existing menu allergen labels
 * (the same ids the guest menu already translates), not a new taxonomy.
 * The approval mockup shows one example, gluten. The menu model is a list,
 * so a guest may select more than one.
 */
export const GUEST_ALLERGEN_IDS = [
  "sesame",
  "gluten",
  "egg",
  "milk",
  "fish",
  "soy",
  "tree-nuts",
  "nuts",
  "peanut",
  "peanuts",
  "shellfish",
  "celery",
  "mustard",
  "lupin",
  "molluscs",
  "sulphites",
  "wheat",
];

const ALLOWED = new Set(GUEST_ALLERGEN_IDS);

export function guestAllergenSelection(raw, allergyFlag, rawText) {
  const allergyText = typeof rawText === "string" ? rawText.trim() : "";
  if ((rawText !== undefined && typeof rawText !== "string") || allergyText.length > 160
    || /[\p{Cc}\p{Cf}]/u.test(allergyText)) {
    const error = new Error("The unverified allergy note must be plain text, up to 160 characters.");
    error.code = "invalid-argument";
    throw error;
  }
  const seen = new Set();
  const tags = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const tag = String(entry ?? "").trim().toLowerCase();
    if (!tag || seen.has(tag)) continue;
    if (!ALLOWED.has(tag)) {
      const error = new Error("A selected allergen is not recognized.");
      error.code = "invalid-argument";
      throw error;
    }
    seen.add(tag);
    tags.push(tag);
  }
  const ordered = GUEST_ALLERGEN_IDS.filter((id) => seen.has(id));
  const flagged = allergyFlag === true || ordered.length > 0 || allergyText.length > 0;
  return { allergyFlag: flagged, guestAllergens: flagged ? ordered : [], ...(allergyText ? { allergyText } : {}) };
}
