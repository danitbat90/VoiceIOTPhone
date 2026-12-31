import { courseOf } from "./drinkTiming.js";

const ALCOHOL_COURSES = new Set(["wine", "beer", "cocktail", "alcohol"]);
const ALCOHOL_PORTIONS = new Set(["יין", "אלכוהול", "קוקטייל", "בירה", "wine", "beer", "cocktail", "alcohol"]);

/** Category-name markers. Short Latin words use a letter boundary so "gin" does not match "ginger". */
const ALCOHOL_NAME_MARKERS = [
  "אלכוהול", "alcohol",
  "יינות", "יין", "wine",
  "בירות", "בירה", "beer",
  "קוקטייל", "cocktail",
  "וודקה", "vodka",
  "וויסקי", "ויסקי", "whisky", "whiskey",
  "ג'ין", "gin",
  "רום", "rum",
  "טקילה", "tequila",
  "קוניאק", "cognac",
  "ליקר", "liqueur",
  "אפריטיף", "aperitif",
  "מבעבע", "prosecco", "champagne", "שמפניה",
  "אניס",
  "רוזה",
];

function nameHasMarker(value, marker) {
  if (/^[a-z]+$/i.test(marker) && marker.length <= 5) {
    return new RegExp(`(^|[^a-z])${marker}([^a-z]|$)`, "i").test(value);
  }
  return value.includes(marker.toLowerCase());
}

export function categoryNameIsAlcohol(name) {
  const value = String(name ?? "").trim().toLowerCase();
  if (!value) return false;
  return ALCOHOL_NAME_MARKERS.some((marker) => nameHasMarker(value, marker));
}

export function categoryChainIsAlcohol(categoryId, categories) {
  let id = String(categoryId ?? "").trim();
  const seen = new Set();
  while (id && !seen.has(id)) {
    seen.add(id);
    const category = categories?.get(id);
    if (!category) return false;
    if (categoryNameIsAlcohol(category.name)) return true;
    id = String(category.parentCategoryId ?? "").trim();
  }
  return false;
}

/** Wine, beer, cocktails, and spirits. Soft drinks stay false even when their course is "drink". */
export function menuItemIsAlcohol(item, categories = new Map()) {
  if (!item || typeof item !== "object") return false;
  if (typeof item.isAlcohol === "boolean") return item.isAlcohol;
  if (item.alcoholic === true || item.alcohol === true) return true;
  const course = courseOf(item.courseType ?? item.course);
  if (ALCOHOL_COURSES.has(course)) return true;
  const portion = String(item.portionDescription ?? "").trim().toLowerCase();
  if (ALCOHOL_PORTIONS.has(portion)) return true;
  return categoryChainIsAlcohol(item.categoryId, categories);
}

export async function loadMenuCategories(getCategory, items) {
  const categories = new Map();
  async function read(ids) {
    const missing = [...new Set(ids.map((id) => String(id ?? "").trim()).filter((id) => id && !categories.has(id)))];
    if (!missing.length) return;
    const snaps = await Promise.all(missing.map((id) => Promise.resolve(getCategory(id))));
    snaps.forEach((snap, index) => {
      const id = snap?.id || missing[index];
      categories.set(id, snap?.exists ? snap.data() : null);
    });
  }
  await read((items ?? []).map((item) => item?.categoryId));
  await read([...categories.values()].map((category) => category?.parentCategoryId));
  return categories;
}
