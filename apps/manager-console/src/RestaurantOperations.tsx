import {
  createMenu,
  createMenuCategory,
  createMenuItem,
  createModifierGroup,
  updateModifierGroup,
  updateMenuItemDetails,
  setMenuActive,
  setMenuCategoryActive,
  setMenuItemImageUrl,
  setMenuItemKnowledgeVerification,
  setMenuItemLocalizedNames,
  sanitizeLocalizedNames,
  reorderMenuCategories,
  siblingCategoryOrder,
  updateMenuCategoryHebrewName,
  setMenuItemAlcohol,
  updateMenuItemHebrewSource,
  setMenuItemBranchSetting,
  setMenuItemBranchStock,
  setMenuItemStock,
  resolveMenuStock,
  subscribeMenuData,
  subscribeMenuStock,
  updateRestaurantProfile,
  normalizeTranscriptRetentionDays,
  type BranchProfile,
  type Menu,
  type MenuCategory,
  type MenuItem,
  type MenuItemBranchSetting,
  type MenuStockMaps,
  type MenuStockStatus,
  type ModifierGroup,
  type RestaurantProfile,
} from "@voice-iot-waiter/firebase-data";
import { LOCALES, MESSAGES, type Locale } from "@voice-iot-waiter/i18n";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useRef, useState } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";
import { allergenName } from "./allergenNames";
import { ImageUploadFields, imageValueFromForm } from "./ImageUploadFields";

type Props = {
  mode: "profile" | "menu";
  restaurant: RestaurantProfile;
  branches: BranchProfile[];
  locale: Locale;
};

const csv = (value: FormDataEntryValue | null) => String(value ?? "")
  .split(",")
  .map((part) => part.trim())
  .filter(Boolean);

const VOICE_START_LANGUAGE_CATALOG = [
  { code: "he", labelHe: "עברית", labelEn: "Hebrew", labelRu: "Иврит", labelAr: "العبرية" },
  { code: "en", labelHe: "אנגלית", labelEn: "English", labelRu: "Английский", labelAr: "الإنجليزية" },
  { code: "fr", labelHe: "צרפתית", labelEn: "French", labelRu: "Французский", labelAr: "الفرنسية" },
  { code: "ru", labelHe: "רוסית", labelEn: "Russian", labelRu: "Русский", labelAr: "الروسية" },
  { code: "ar", labelHe: "ערבית", labelEn: "Arabic", labelRu: "Арабский", labelAr: "العربية" },
  { code: "es", labelHe: "ספרדית", labelEn: "Spanish", labelRu: "Испанский", labelAr: "الإسبانية" },
  { code: "de", labelHe: "גרמנית", labelEn: "German", labelRu: "Немецкий", labelAr: "الألمانية" },
] as const;

function catalogLanguageLabel(
  option: { code: string; labelHe: string; labelEn: string; labelRu?: string; labelAr?: string },
  locale: string,
) {
  if (locale === "he") return option.labelHe;
  if (locale === "ru") return option.labelRu ?? option.labelEn;
  if (locale === "ar") return option.labelAr ?? option.labelEn;
  return option.labelEn;
}

function voiceStartLanguageOptions(restaurant: RestaurantProfile) {
  const supported = new Set(
    (restaurant.supportedLanguages.length ? restaurant.supportedLanguages : [restaurant.defaultLanguage])
      .map((code) => code.trim().toLowerCase().split(/[-_]/)[0])
      .filter(Boolean),
  );
  const selected = String(restaurant.voiceStartLanguage || restaurant.defaultLanguage || "he")
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0] || "he";
  supported.add(selected);
  // Keep common Live languages choosable; save will add the pick into supportedLanguages.
  for (const option of VOICE_START_LANGUAGE_CATALOG) supported.add(option.code);
  return [...supported].map((code) => {
    const known = VOICE_START_LANGUAGE_CATALOG.find((option) => option.code === code);
    return known ?? { code, labelHe: code, labelEn: code, labelRu: code, labelAr: code };
  });
}

function guestNameLanguageCodes(restaurant: RestaurantProfile): string[] {
  const codes = new Set<string>();
  for (const value of [...restaurant.supportedLanguages, ...LOCALES]) {
    const code = String(value).trim().toLowerCase().split(/[-_]/)[0] ?? "";
    if (/^[a-z]{2,3}$/.test(code) && code !== "he") codes.add(code);
  }
  return [...codes];
}

const MENU_STOCK_STATUSES: MenuStockStatus[] = ["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"];

function stockLabel(status: MenuStockStatus, stockLeft: number | null, locale: string): string {
  if (status === "LIMITED") {
    const count = stockLeft ?? 0;
    return menuOpCopy(locale, `נותרו ${count}`, `Only ${count} left`, `Осталось ${count}`, `متبقٍ ${count}`);
  }
  if (status === "OUT_OF_STOCK") return menuOpCopy(locale, "אזל", "Out of stock", "Нет в наличии", "غير متوفر");
  if (status === "HIDDEN") return menuOpCopy(locale, "בארכיון", "Archived", "В архиве", "مؤرشف");
  return menuOpCopy(locale, "זמין", "Available", "В наличии", "متوفر");
}

function guestNamesFromForm(data: FormData, restaurant: RestaurantProfile): Record<string, string> {
  const names: Record<string, string> = {};
  for (const code of guestNameLanguageCodes(restaurant)) {
    names[code] = String(data.get(`guestName-${code}`) ?? "");
  }
  return sanitizeLocalizedNames(names);
}

function GuestNameFields({ restaurant, locale, values }: {
  restaurant: RestaurantProfile;
  locale: string;
  values?: Record<string, string>;
}) {
  const codes = guestNameLanguageCodes(restaurant);
  if (!codes.length) return null;
  return (
    <>
      {codes.map((code) => {
        const known = VOICE_START_LANGUAGE_CATALOG.find((option) => option.code === code);
        const label = known ? catalogLanguageLabel(known, locale) : code;
        return (
          <label className="field" key={code}>
            <span>{menuOpCopy(locale, `שם לאורח · ${label}`, `Guest name · ${label}`, `Имя для гостя · ${label}`, `اسم للضيف · ${label}`)}</span>
            <input name={`guestName-${code}`} defaultValue={values?.[code] ?? ""} maxLength={160} />
          </label>
        );
      })}
    </>
  );
}

function knowledgeStatusOptions(locale: string) {
  return (
    <>
      <option value="UNKNOWN">{menuOpCopy(locale, "לא ידוע", "Unknown", "Неизвестно", "غير معروف")}</option>
      <option value="PARTIAL">{menuOpCopy(locale, "חלקי", "Partial", "Частично", "جزئي")}</option>
      <option value="VERIFIED">{menuOpCopy(locale, "מאומת", "Verified", "Проверено", "موثّق")}</option>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function Notice({ message, error }: { message: string | null; error: string | null }) {
  return <>{message && <div className="notice success">{message}</div>}{error && <div className="notice error">{error}</div>}</>;
}

type DemoCategoryKey = "starters" | "mains" | "desserts" | "drinks";

type DemoDishSpec = {
  name: string;
  categoryKey: DemoCategoryKey;
  description: string;
  price: number;
  aliases?: string[];
  ingredients: string[];
  allergens: string[];
  mayContain: string[];
  dietaryTags: string[];
  flavorTags: string[];
  recommendationTags: string[];
  spiceLevel: MenuItem["spiceLevel"];
  servesPeople: number;
  prepMin: number;
  prepMax: number;
  station: string;
  course: string;
};

function menuOpCopy(locale: string, he: string, en: string, ru: string, ar: string) {
  if (locale === "he") return he;
  if (locale === "ru") return ru;
  if (locale === "ar") return ar;
  return en;
}

export function RestaurantOperations({ mode, restaurant, branches, locale }: Props) {
  const [menus, setMenus] = useState<Menu[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [modifiers, setModifiers] = useState<ModifierGroup[]>([]);
  const [branchSettings, setBranchSettings] = useState<MenuItemBranchSetting[]>([]);
  const [menuStock, setMenuStock] = useState<MenuStockMaps>({ items: {}, branchSettings: {} });
  const [stations, setStations] = useState<Array<{ id: string; name: string; status: "ACTIVE" | "PAUSED" }>>([]);
  const [stationsReady, setStationsReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dishQuery, setDishQuery] = useState("");
  const [selectedMenuId, setSelectedMenuId] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [createPanel, setCreatePanel] = useState<null | "menu" | "category" | "dish" | "modifier">(null);
  const [translationRetry, setTranslationRetry] = useState<null | { kind: "category" | "dish" | "option"; id: string; missingOnly: boolean }>(null);

  const [online, setOnline] = useState(navigator.onLine);
  const [retry, setRetry] = useState(0);
  const [catalogLive, setCatalogLive] = useState(false);
  const [stockLive, setStockLive] = useState(false);
  const [feedError, setFeedError] = useState(false);
  const [hasData, setHasData] = useState(false);
  const saving = useRef(false);
  const locked = !online || (mode === "menu" && (feedError || !catalogLive || !stockLive));
  useEffect(() => {
    const disconnect = () => { setOnline(false); setCatalogLive(false); setStockLive(false); };
    const connect = () => { setOnline(true); setRetry(value => value + 1); };
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", connect);
    return () => {
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", connect);
    };
  }, []);
  useEffect(() => {
    setMenus([]); setCategories([]); setItems([]); setModifiers([]); setBranchSettings([]);
    setMenuStock({ items: {}, branchSettings: {} });
    setHasData(false); setMessage(null); setError(null);
  }, [restaurant.id]);
  useEffect(() => {
    if (!online || mode !== "menu") return;
    let active = true;
    setFeedError(false);
    setCatalogLive(false);
    setStockLive(false);
    const failed = () => { if (active) setFeedError(true); };
    const menu = subscribeMenuData(getDb(), restaurant.id, data => {
      if (!active) return;
      setMenus(data.menus);
      setCategories(data.categories);
      setItems(data.items);
      setModifiers(data.modifiers);
      setBranchSettings(data.branchSettings);
    }, failed, undefined, live => {
      if (active) { setCatalogLive(live); if (live) setHasData(true); }
    });
    const stock = subscribeMenuStock(getDb(), restaurant.id, data => {
      if (active) setMenuStock(data);
    }, failed, undefined, live => { if (active) setStockLive(live); });
    return () => { active = false; menu(); stock(); };
  }, [restaurant.id, mode, online, retry]);

  const stationBranchId = branches[0]?.id ?? "";
  useEffect(() => {
    setStations([]);
    setStationsReady(false);
    if (!stationBranchId || !online) return;
    let active = true;
    const callable = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Array<{ id: string; name: string; status: "ACTIVE" | "PAUSED" }> }>(getFirebaseFunctions(), "listPreparationStations");
    void callable({ restaurantId: restaurant.id, branchId: stationBranchId })
      .then((result) => { if (active) { setStations(result.data.stations); setStationsReady(true); } })
      .catch(() => { if (active) { setStations([]); setStationsReady(true); } });
    return () => { active = false; };
  }, [restaurant.id, stationBranchId, message, online, retry]);

  useEffect(() => {
    setDishQuery("");
    setSelectedCategoryId("all");
    setExpandedItemId(null);
    setCreatePanel(null);
    setSelectedMenuId("");
  }, [restaurant.id]);

  useEffect(() => {
    if (!menus.length) {
      setSelectedMenuId("");
      return;
    }
    if (selectedMenuId && menus.some((menu) => menu.id === selectedMenuId)) return;
    const preferred = menus.find((menu) => menu.isDefault && menu.active)
      ?? menus.find((menu) => menu.isDefault)
      ?? menus.find((menu) => menu.active)
      ?? menus[0];
    setSelectedMenuId(preferred.id);
  }, [menus, selectedMenuId]);

  const menuItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.menuId, (counts.get(item.menuId) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  useEffect(() => {
    if (selectedCategoryId === "all") return;
    const stillValid = categories.some((category) => category.id === selectedCategoryId && category.menuId === selectedMenuId);
    if (!stillValid) setSelectedCategoryId("all");
  }, [categories, selectedMenuId, selectedCategoryId]);

  const categoryMap = useMemo(() => new Map(categories.map((row) => [row.id, row.name])), [categories]);
  const categoryById = useMemo(() => new Map(categories.map((row) => [row.id, row])), [categories]);

  const selectedMenu = useMemo(
    () => menus.find((menu) => menu.id === selectedMenuId) ?? null,
    [menus, selectedMenuId],
  );

  const menuCategories = useMemo(
    () => categories
      .filter((category) => category.menuId === selectedMenuId)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [categories, selectedMenuId],
  );
  const categoryRows = useMemo(() => {
    const ids = new Set(menuCategories.map((category) => category.id));
    const children = new Map<string, MenuCategory[]>();
    const roots: MenuCategory[] = [];
    for (const category of menuCategories) {
      const parentId = category.parentCategoryId;
      if (parentId && ids.has(parentId)) {
        const list = children.get(parentId) ?? [];
        list.push(category);
        children.set(parentId, list);
      } else {
        roots.push(category);
      }
    }
    const rows: Array<{ category: MenuCategory; depth: number }> = [];
    const walk = (category: MenuCategory, depth: number) => {
      rows.push({ category, depth });
      for (const child of children.get(category.id) ?? []) walk(child, depth + 1);
    };
    for (const root of roots) walk(root, 0);
    return rows;
  }, [menuCategories]);

  const itemsInSelectedMenu = useMemo(
    () => items.filter((item) => item.menuId === selectedMenuId),
    [items, selectedMenuId],
  );

  const dishCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of itemsInSelectedMenu) {
      counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [itemsInSelectedMenu]);

  function dishCountFor(categoryId: string, seen = new Set<string>()): number {
    if (seen.has(categoryId)) return 0;
    seen.add(categoryId);
    const direct = dishCountByCategory.get(categoryId) ?? 0;
    return menuCategories.reduce((sum, category) => (
      category.parentCategoryId === categoryId ? sum + dishCountFor(category.id, seen) : sum
    ), direct);
  }

  const selectedCategoryIds = useMemo(() => {
    if (selectedCategoryId === "all") return null;
    const ids = new Set<string>();
    const walk = (categoryId: string) => {
      if (ids.has(categoryId)) return;
      ids.add(categoryId);
      for (const category of menuCategories) {
        if (category.parentCategoryId === categoryId) walk(category.id);
      }
    };
    walk(selectedCategoryId);
    return ids;
  }, [menuCategories, selectedCategoryId]);

  const visibleItems = useMemo(() => {
    const query = dishQuery.trim().toLowerCase();
    return itemsInSelectedMenu
      .filter((item) => selectedCategoryIds === null || selectedCategoryIds.has(item.categoryId))
      .filter((item) => {
        if (!query) return true;
        const categoryName = categoryMap.get(item.categoryId) ?? "";
        const haystack = [
          item.name,
          item.description,
          categoryName,
          ...(item.aliases ?? []),
        ].join(" ").toLowerCase();
        return haystack.includes(query);
      })
      .slice()
      .sort((a, b) => {
        const categoryA = categoryById.get(a.categoryId)?.sortOrder ?? Number.MAX_SAFE_INTEGER;
        const categoryB = categoryById.get(b.categoryId)?.sortOrder ?? Number.MAX_SAFE_INTEGER;
        if (categoryA !== categoryB) return categoryA - categoryB;
        return a.name.localeCompare(b.name);
      });
  }, [itemsInSelectedMenu, selectedCategoryIds, dishQuery, categoryMap, categoryById]);

  const activeCategoriesForCreate = useMemo(
    () => categories.filter((category) => category.active && menus.find((menu) => menu.id === category.menuId)?.active),
    [categories, menus],
  );

  function toggleCreatePanel(panel: "menu" | "category" | "dish" | "modifier") {
    setCreatePanel((current) => (current === panel ? null : panel));
  }

  function selectCategory(categoryId: string) {
    setSelectedCategoryId(categoryId);
    setExpandedItemId(null);
  }

  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    if (locked || !navigator.onLine || saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(success);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : menuOpCopy(locale, "לא ניתן לשמור", "Unable to save", "Не удалось сохранить", "تعذر الحفظ"));
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function completeMenuTranslations() {
    const selectedItems = items.filter((item) => item.menuId === selectedMenuId);
    const itemIds = new Set(selectedItems.map((item) => item.id));
    const targets = [
      ...menuCategories.map(({ id }) => ({ kind: "category" as const, id })),
      ...selectedItems.map(({ id }) => ({ kind: "dish" as const, id })),
      ...modifiers.filter((group) => itemIds.has(group.menuItemId))
        .map(({ id }) => ({ kind: "option" as const, id })),
    ];
    for (const target of targets) {
      await cacheCatalogTranslations(target.kind, target.id, true);
    }
  }

  async function cacheCatalogTranslations(kind: "category" | "dish" | "option", id: string, missingOnly = false) {
    const callable = httpsCallable(getFirebaseFunctions(), "cacheMenuCatalogTranslations");
    try {
      await callable({ restaurantId: restaurant.id, kind, id, missingOnly });
      setTranslationRetry(null);
    } catch (reason) {
      setTranslationRetry({ kind, id, missingOnly });
      throw new Error(
        reason instanceof Error
          ? reason.message
          : menuOpCopy(locale, "התרגום נכשל. העברית נשמרה. אפשר לנסות שוב.", "Translation failed. Hebrew was kept. You can retry.", "Перевод не удался. Иврит сохранён. Можно повторить.", "فشلت الترجمة. بقيت العبرية. يمكن المحاولة مرة أخرى."),
      );
    }
  }

  async function seedHebrewDemoMenu() {
    if (!branches.length) {
      throw new Error(menuOpCopy(locale, "נדרש לפחות סניף אחד פעיל כדי ליצור תפריט בדיקות.", "At least one branch is required to create a demo menu.", "Для создания демо-меню нужен хотя бы один филиал.", "يلزم فرع نشط واحد على الأقل لإنشاء قائمة تجريبية."));
    }
    const db = getDb();
    const restaurantLabel = restaurant.name.trim() || menuOpCopy(locale, "המסעדה", "Restaurant", "Ресторан", "المطعم");
    const demoMenuName = menuOpCopy(locale, `תפריט דמו ${restaurantLabel}`, `Demo menu ${restaurantLabel}`, `Демо-меню ${restaurantLabel}`, `قائمة تجريبية ${restaurantLabel}`);
    const signatureBurgerName = `המבורגר ${restaurantLabel}`;
    const demoCategories = [
      { key: "starters" as const, name: "מנות פתיחה" },
      { key: "mains" as const, name: "עיקריות" },
      { key: "desserts" as const, name: "קינוחים" },
      { key: "drinks" as const, name: "שתייה" },
    ];
    const demoDishes: DemoDishSpec[] = [
      {
        name: "חומוס הבית",
        categoryKey: "starters",
        description: "חומוס טרי עם שמן זית, פפריקה ופיתות חמות",
        price: 34,
        ingredients: ["חומוס", "טחינה", "לימון", "שום", "שמן זית"],
        allergens: ["sesame"],
        mayContain: ["gluten"],
        dietaryTags: ["vegetarian"],
        flavorTags: ["creamy", "savory"],
        recommendationTags: ["popular", "sharing"],
        spiceLevel: "NONE",
        servesPeople: 2,
        prepMin: 6,
        prepMax: 10,
        station: "cold",
        course: "starter",
      },
      {
        name: "סלט ישראלי קצוץ",
        categoryKey: "starters",
        description: "עגבניות, מלפפון, בצל סגול, עשבי תיבול ולימון",
        price: 31,
        ingredients: ["עגבנייה", "מלפפון", "בצל סגול", "פטרוזיליה", "נענע", "לימון"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "gluten-free"],
        flavorTags: ["fresh", "citrus"],
        recommendationTags: ["light"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 5,
        prepMax: 8,
        station: "cold",
        course: "starter",
      },
      {
        name: "פלאפל בפיתה",
        categoryKey: "mains",
        description: "פלאפל חם בפיתה עם סלטים וטחינה",
        price: 46,
        ingredients: ["חומוס", "עשבי תיבול", "בצל", "פיתה", "טחינה"],
        allergens: ["sesame", "gluten"],
        mayContain: [],
        dietaryTags: ["vegetarian"],
        flavorTags: ["crispy", "savory"],
        recommendationTags: ["popular", "quick"],
        spiceLevel: "MILD",
        servesPeople: 1,
        prepMin: 8,
        prepMax: 12,
        station: "fryer",
        course: "main",
      },
      {
        name: "שקשוקה קלאסית",
        categoryKey: "mains",
        description: "ביצים ברוטב עגבניות חריף עדין, מוגש עם לחם",
        price: 58,
        ingredients: ["ביצים", "עגבניות", "פלפל", "שום", "לחם"],
        allergens: ["egg", "gluten"],
        mayContain: [],
        dietaryTags: ["vegetarian"],
        flavorTags: ["spicy", "rich"],
        recommendationTags: ["signature"],
        spiceLevel: "MEDIUM",
        servesPeople: 1,
        prepMin: 10,
        prepMax: 16,
        station: "hot line",
        course: "main",
      },
      {
        name: signatureBurgerName,
        categoryKey: "mains",
        description: "220 גרם בקר, חסה, עגבנייה ורוטב הבית",
        price: 79,
        ingredients: ["בקר", "לחמנייה", "חסה", "עגבנייה", "רוטב הבית"],
        allergens: ["gluten"],
        mayContain: ["sesame"],
        dietaryTags: [],
        flavorTags: ["smoky", "juicy"],
        recommendationTags: ["popular", "signature"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 14,
        prepMax: 20,
        station: "grill",
        course: "main",
      },
      {
        name: "שניצל קריספי עם צ׳יפס",
        categoryKey: "mains",
        description: "שניצל עוף פריך לצד צ׳יפס ורוטב שום",
        price: 72,
        ingredients: ["עוף", "פירורי לחם", "ביצה", "תפוח אדמה", "שום"],
        allergens: ["gluten", "egg"],
        mayContain: [],
        dietaryTags: [],
        flavorTags: ["crispy", "comfort"],
        recommendationTags: ["kids", "popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 13,
        prepMax: 18,
        station: "fryer",
        course: "main",
      },
      {
        name: "פסטה רוזה",
        categoryKey: "mains",
        description: "פנה ברוטב עגבניות-שמנת עם פרמזן ובזיליקום",
        price: 67,
        aliases: ["פסטה", "pasta", "פנה"],
        ingredients: ["פסטה", "שמנת", "עגבניות", "פרמזן", "בזיליקום"],
        allergens: ["gluten", "milk"],
        mayContain: ["egg"],
        dietaryTags: ["vegetarian"],
        flavorTags: ["creamy", "tomato"],
        recommendationTags: ["comfort"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 12,
        prepMax: 17,
        station: "pasta",
        course: "main",
      },
      {
        name: "סלמון עשבי תיבול",
        categoryKey: "mains",
        description: "פילה סלמון צלוי עם עשבי תיבול, לימון וירקות העונה",
        price: 89,
        aliases: ["דג", "דגים", "סלמון", "salmon", "fish"],
        ingredients: ["סלמון", "עשבי תיבול", "לימון", "ירקות העונה", "שמן זית"],
        allergens: ["fish"],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["fresh", "herbal"],
        recommendationTags: ["light", "popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 16,
        prepMax: 22,
        station: "grill",
        course: "main",
      },
      {
        name: "דניס בתנור",
        categoryKey: "mains",
        description: "דניס שלם בתנור עם שום, לימון ועשבי תיבול",
        price: 96,
        aliases: ["דג", "דגים", "דניס", "sea bass", "bass", "fish"],
        ingredients: ["דניס", "שום", "לימון", "עשבי תיבול", "שמן זית"],
        allergens: ["fish"],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["citrus", "savory"],
        recommendationTags: ["signature"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 18,
        prepMax: 26,
        station: "oven",
        course: "main",
      },
      {
        name: "פילה טונה צרוב",
        categoryKey: "mains",
        description: "פילה טונה צרוב במעט שומשום, מוגש עם סלט אדממה",
        price: 92,
        aliases: ["דג", "דגים", "טונה", "tuna", "fish"],
        ingredients: ["טונה", "שומשום", "סויה", "אדממה", "שומשום קלוי"],
        allergens: ["fish", "sesame", "soy"],
        mayContain: [],
        dietaryTags: [],
        flavorTags: ["seared", "umami"],
        recommendationTags: ["light"],
        spiceLevel: "MILD",
        servesPeople: 1,
        prepMin: 12,
        prepMax: 16,
        station: "grill",
        course: "main",
      },
      {
        name: "לברק בלימון ושום",
        categoryKey: "mains",
        description: "פילה לברק על מחבת עם חמאה, לימון ושום",
        price: 94,
        aliases: ["דג", "דגים", "לברק", "branzino", "fish"],
        ingredients: ["לברק", "חמאה", "לימון", "שום", "פטרוזיליה"],
        allergens: ["fish", "milk"],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["buttery", "citrus"],
        recommendationTags: ["popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 15,
        prepMax: 20,
        station: "hot line",
        course: "main",
      },
      {
        name: "כרובית צלויה בטחינה",
        categoryKey: "mains",
        description: "כרובית שלמה צלויה עם טחינה, צנוברים וסילאן",
        price: 62,
        aliases: ["צמחוני", "טבעוני", "כרובית", "vegetarian", "vegan"],
        ingredients: ["כרובית", "טחינה", "סילאן", "צנובר", "שמן זית"],
        allergens: ["sesame", "tree-nuts"],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["roasted", "nutty"],
        recommendationTags: ["vegetarian", "sharing"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 14,
        prepMax: 20,
        station: "oven",
        course: "main",
      },
      {
        name: "מוסקה ירקות",
        categoryKey: "mains",
        description: "שכבות חציל, קישוא ועגבניות עם גבינת פטה",
        price: 64,
        aliases: ["צמחוני", "מוסקה", "חציל", "vegetarian"],
        ingredients: ["חציל", "קישוא", "עגבניות", "פטה", "שמן זית"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["vegetarian", "gluten-free"],
        flavorTags: ["rich", "savory"],
        recommendationTags: ["vegetarian", "comfort"],
        spiceLevel: "MILD",
        servesPeople: 1,
        prepMin: 16,
        prepMax: 22,
        station: "oven",
        course: "main",
      },
      {
        name: "פטריות פורטובלו ממולאות",
        categoryKey: "mains",
        description: "פורטובלו ממולא בעשבי תיבול, גבינה ושקדים",
        price: 68,
        aliases: ["צמחוני", "פטריות", "פורטובלו", "vegetarian"],
        ingredients: ["פטריות פורטובלו", "גבינה", "עשבי תיבול", "שקדים", "שום"],
        allergens: ["milk", "tree-nuts"],
        mayContain: [],
        dietaryTags: ["vegetarian", "gluten-free"],
        flavorTags: ["earthy", "cheesy"],
        recommendationTags: ["vegetarian"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 13,
        prepMax: 18,
        station: "oven",
        course: "main",
      },
      {
        name: "שניצל ירקות",
        categoryKey: "mains",
        description: "שניצל ירקות פריך עם צ׳יפס ורוטב יוגורט",
        price: 59,
        aliases: ["צמחוני", "שניצל", "ירקות", "vegetarian"],
        ingredients: ["קישוא", "גזר", "תפוח אדמה", "פירורי לחם", "יוגורט"],
        allergens: ["gluten", "egg", "milk"],
        mayContain: [],
        dietaryTags: ["vegetarian"],
        flavorTags: ["crispy", "comfort"],
        recommendationTags: ["kids", "vegetarian"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 12,
        prepMax: 16,
        station: "fryer",
        course: "main",
      },
      {
        name: "סטייק אנטריקוט",
        categoryKey: "mains",
        description: "300 גרם אנטריקוט על הגריל, מוגש עם צ׳יפס ורוטב פלפל",
        price: 128,
        aliases: ["סטייק", "אנטריקוט", "בשר", "steak", "entrecote", "meat"],
        ingredients: ["אנטריקוט", "מלח", "פלפל", "חמאה", "תפוח אדמה"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["smoky", "juicy"],
        recommendationTags: ["signature", "steak"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 16,
        prepMax: 24,
        station: "grill",
        course: "main",
      },
      {
        name: "סטייק פילה מדומדם",
        categoryKey: "mains",
        description: "פילה בקר רך עם רוטב יין אדום ופטריות",
        price: 142,
        aliases: ["סטייק", "פילה", "בשר", "steak", "fillet", "meat"],
        ingredients: ["פילה בקר", "יין אדום", "פטריות", "חמאה", "שום"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["tender", "rich"],
        recommendationTags: ["signature", "steak"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 15,
        prepMax: 22,
        station: "grill",
        course: "main",
      },
      {
        name: "סטייק סינטה",
        categoryKey: "mains",
        description: "סינטה עסיסית על הגריל עם מלח גס ועשבי תיבול",
        price: 118,
        aliases: ["סטייק", "סינטה", "בשר", "steak", "sirloin", "meat"],
        ingredients: ["סינטה", "מלח גס", "עשבי תיבול", "שמן זית"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["grilled", "savory"],
        recommendationTags: ["popular", "steak"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 14,
        prepMax: 20,
        station: "grill",
        course: "main",
      },
      {
        name: "סטייק ריב איי",
        categoryKey: "mains",
        description: "ריב איי עם עצם, צרוב חזק וחמאת שום",
        price: 136,
        aliases: ["סטייק", "ריב איי", "בשר", "steak", "ribeye", "meat"],
        ingredients: ["ריב איי", "חמאה", "שום", "טימין", "מלח"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["gluten-free"],
        flavorTags: ["marbled", "smoky"],
        recommendationTags: ["signature", "steak"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 16,
        prepMax: 24,
        station: "grill",
        course: "main",
      },
      {
        name: "מלבי פיסטוק",
        categoryKey: "desserts",
        description: "מלבי קר עם קוקוס ופיסטוק קלוי",
        price: 36,
        ingredients: ["חלב", "קורנפלור", "מי ורדים", "פיסטוק", "קוקוס"],
        allergens: ["milk", "tree-nuts"],
        mayContain: ["sesame"],
        dietaryTags: ["vegetarian"],
        flavorTags: ["sweet", "floral"],
        recommendationTags: ["dessert", "light"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 4,
        prepMax: 7,
        station: "pastry",
        course: "dessert",
      },
      {
        name: "אספרסו",
        categoryKey: "drinks",
        description: "אספרסו קצר וחזק",
        price: 12,
        aliases: ["קפה", "אספרסו", "espresso", "coffee", "שתייה", "שתיה"],
        ingredients: ["קפה"],
        allergens: [],
        mayContain: ["milk"],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["bitter", "strong"],
        recommendationTags: ["coffee", "hot"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 2,
        prepMax: 4,
        station: "bar",
        course: "drink",
      },
      {
        name: "קפה שחור",
        categoryKey: "drinks",
        description: "קפה שחור מסונן, מוגש חם",
        price: 12,
        aliases: ["קפה", "שחור", "black coffee", "coffee", "שתייה", "שתיה"],
        ingredients: ["קפה", "מים"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["bitter", "hot"],
        recommendationTags: ["coffee", "hot"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 2,
        prepMax: 5,
        station: "bar",
        course: "drink",
      },
      {
        name: "קפה הפוך",
        categoryKey: "drinks",
        description: "אספרסו עם חלב מוקצף",
        price: 16,
        aliases: ["קפה", "הפוך", "לאטה", "latte", "coffee", "שתייה", "שתיה"],
        ingredients: ["קפה", "חלב"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["vegetarian", "gluten-free"],
        flavorTags: ["creamy", "hot"],
        recommendationTags: ["coffee", "popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 3,
        prepMax: 6,
        station: "bar",
        course: "drink",
      },
      {
        name: "קפוצ׳ינו",
        categoryKey: "drinks",
        description: "קפוצ׳ינו קלאסי עם קצף חלב",
        price: 16,
        aliases: ["קפה", "קפוצ׳ינו", "קפוצ'ינו", "cappuccino", "coffee", "שתייה", "שתיה"],
        ingredients: ["קפה", "חלב"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["vegetarian", "gluten-free"],
        flavorTags: ["creamy", "foamy"],
        recommendationTags: ["coffee", "hot"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 3,
        prepMax: 6,
        station: "bar",
        course: "drink",
      },
      {
        name: "קפה קר",
        categoryKey: "drinks",
        description: "קפה קר עם קרח וחלב",
        price: 18,
        aliases: ["קפה", "קפה קר", "iced coffee", "coffee", "שתייה", "שתיה"],
        ingredients: ["קפה", "חלב", "קרח"],
        allergens: ["milk"],
        mayContain: [],
        dietaryTags: ["vegetarian", "gluten-free"],
        flavorTags: ["cold", "sweet"],
        recommendationTags: ["coffee", "cold"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 3,
        prepMax: 6,
        station: "bar",
        course: "drink",
      },
      {
        name: "קוקה קולה",
        categoryKey: "drinks",
        description: "פחית קוקה קולה קרה",
        price: 14,
        aliases: ["קולה", "קוקה קולה", "קוקה", "coke", "coca cola", "cola", "סודה", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים", "סוכר", "צבע קרמל"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["sweet", "fizzy"],
        recommendationTags: ["soda", "popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
      {
        name: "קולה זירו",
        categoryKey: "drinks",
        description: "פחית קוקה קולה זירו ללא סוכר",
        price: 14,
        aliases: ["זירו", "קולה זירו", "diet coke", "zero", "cola", "סודה", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים", "ממתיקים", "צבע קרמל"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["fizzy", "light"],
        recommendationTags: ["soda"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
      {
        name: "סבן אפ",
        categoryKey: "drinks",
        description: "פחית 7up לימון-ליים",
        price: 14,
        aliases: ["סבן אפ", "7up", "seven up", "לימון", "סודה", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים", "סוכר", "לימון", "ליים"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["citrus", "fizzy"],
        recommendationTags: ["soda", "popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
      {
        name: "ספרייט",
        categoryKey: "drinks",
        description: "פחית ספרייט קרה",
        price: 14,
        aliases: ["ספרייט", "sprite", "לימון", "סודה", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים", "סוכר", "לימון", "ליים"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["citrus", "fizzy"],
        recommendationTags: ["soda"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
      {
        name: "מירנדה",
        categoryKey: "drinks",
        description: "פחית מירנדה בטעם תפוז",
        price: 14,
        aliases: ["מירנדה", "miranda", "mirinda", "תפוז", "סודה", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים", "סוכר", "תפוז"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["orange", "fizzy"],
        recommendationTags: ["soda", "popular"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
      {
        name: "פאנטה",
        categoryKey: "drinks",
        description: "פחית פאנטה תפוז",
        price: 14,
        aliases: ["פאנטה", "fanta", "תפוז", "סודה", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים", "סוכר", "תפוז"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["orange", "fizzy"],
        recommendationTags: ["soda"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
      {
        name: "סודה",
        categoryKey: "drinks",
        description: "סודה מוגזת ללא סוכר",
        price: 10,
        aliases: ["סודה", "soda", "sparkling water", "שתייה", "שתיה"],
        ingredients: ["מים מוגזים"],
        allergens: [],
        mayContain: [],
        dietaryTags: ["vegan", "vegetarian", "gluten-free"],
        flavorTags: ["fizzy", "light"],
        recommendationTags: ["soda"],
        spiceLevel: "NONE",
        servesPeople: 1,
        prepMin: 1,
        prepMax: 2,
        station: "bar",
        course: "drink",
      },
    ];

    const menuByName = new Map(menus.map((menu) => [menu.name, menu]));
    const categoryByMenuAndName = new Map(
      categories.map((category) => [`${category.menuId}:${category.name}`, category]),
    );
    const itemByMenuCategoryName = new Map(
      items.map((item) => [`${item.menuId}:${item.categoryId}:${item.name}`, item]),
    );
    const modifierByItemAndName = new Map(
      modifiers.map((group) => [`${group.menuItemId}:${group.name}`, group]),
    );

    let demoMenuId = menuByName.get(demoMenuName)?.id ?? "";
    if (!demoMenuId) {
      demoMenuId = await createMenu(db, {
        restaurantId: restaurant.id,
        name: demoMenuName,
        currency: restaurant.currency || "ILS",
        language: "he",
        branchIds: branches.map((branch) => branch.id),
        isDefault: menus.length === 0,
      });
    }

    const categoryIds: Record<DemoCategoryKey, string> = {
      starters: "",
      mains: "",
      desserts: "",
      drinks: "",
    };
    for (const categorySpec of demoCategories) {
      const existing = categoryByMenuAndName.get(`${demoMenuId}:${categorySpec.name}`);
      if (existing) {
        categoryIds[categorySpec.key] = existing.id;
        continue;
      }
      categoryIds[categorySpec.key] = await createMenuCategory(db, {
        restaurantId: restaurant.id,
        menuId: demoMenuId,
        name: categorySpec.name,
        sortOrder: demoCategories.findIndex((entry) => entry.key === categorySpec.key) + 1,
        parentCategoryId: null,
      });
    }

    const createdItems: Array<{ id: string; dish: DemoDishSpec }> = [];
    for (const dish of demoDishes) {
      const categoryId = categoryIds[dish.categoryKey];
      const key = `${demoMenuId}:${categoryId}:${dish.name}`;
      const existing = itemByMenuCategoryName.get(key);
      let itemId = existing?.id ?? "";
      if (!itemId) {
        itemId = await createMenuItem(db, {
          restaurantId: restaurant.id,
          menuId: demoMenuId,
          categoryId,
          name: dish.name,
          aliases: dish.aliases ?? [],
          description: dish.description,
          price: dish.price,
          currency: restaurant.currency || "ILS",
          imageUrl: "",
          ingredients: dish.ingredients,
          ingredientDataStatus: "VERIFIED",
          allergens: dish.allergens,
          mayContain: dish.mayContain,
          allergenDataStatus: "VERIFIED",
          dietaryTags: dish.dietaryTags,
          flavorTags: dish.flavorTags,
          recommendationTags: dish.recommendationTags,
          pairingItemIds: [],
          spiceLevel: dish.spiceLevel,
          portionDescription: "מנה",
          servesPeople: dish.servesPeople,
          preparationTimeMin: dish.prepMin,
          preparationTimeMax: dish.prepMax,
          kitchenStation: dish.station,
          courseType: dish.course,
          quickPreparation: dish.prepMax <= 12,
          available: true,
        });
      }
      createdItems.push({ id: itemId, dish });
      for (const branch of branches) {
        await setMenuItemBranchSetting(db, {
          restaurantId: restaurant.id,
          branchId: branch.id,
          menuItemId: itemId,
          available: true,
          preparationTimeMin: dish.prepMin,
          preparationTimeMax: dish.prepMax,
          additionalDelayMinutes: 0,
        });
      }
    }

    const byDishName = new Map(createdItems.map((entry) => [entry.dish.name, entry.id]));
    const requiredModifierGroups = [
      {
        itemName: signatureBurgerName,
        groupName: "בחרי תוספת",
        required: true,
        minSelections: 1,
        maxSelections: 1,
        options: [
          { id: crypto.randomUUID(), name: "צ׳יפס", priceDelta: 0 },
          { id: crypto.randomUUID(), name: "סלט ירוק", priceDelta: 4 },
          { id: crypto.randomUUID(), name: "בטטה אפויה", priceDelta: 6 },
        ],
      },
      {
        itemName: "פלאפל בפיתה",
        groupName: "רטבים",
        required: false,
        minSelections: 0,
        maxSelections: 2,
        options: [
          { id: crypto.randomUUID(), name: "עמבה", priceDelta: 0 },
          { id: crypto.randomUUID(), name: "חריף", priceDelta: 0 },
          { id: crypto.randomUUID(), name: "טחינה נוספת", priceDelta: 2 },
        ],
      },
    ];
    for (const group of requiredModifierGroups) {
      const itemId = byDishName.get(group.itemName);
      if (!itemId) continue;
      if (modifierByItemAndName.has(`${itemId}:${group.groupName}`)) continue;
      await createModifierGroup(db, {
        restaurantId: restaurant.id,
        menuItemId: itemId,
        name: group.groupName,
        required: group.required,
        minSelections: group.minSelections,
        maxSelections: group.maxSelections,
        options: group.options.map((option) => ({
          ...option,
          available: true,
        })),
      });
    }
    return demoMenuId;
  }

  if (mode === "profile") {
    return <>{!online && <p role="alert">{menuOpCopy(locale, "אין חיבור. השמירה מושבתת.", "Offline. Saving is disabled.", "Нет сети. Сохранение отключено.", "لا يوجد اتصال. الحفظ معطّل.")}</p>}<ProfileEditor restaurant={restaurant} busy={busy || locked} locale={locale} run={run} message={message} error={error} /></>;
  }

  return (
    <section className="operations-section menu-browser">
      <Notice message={message} error={error} />
      {locked && <div role={feedError || !online ? "alert" : "status"}>
        {!online ? menuOpCopy(locale, "אין חיבור. העריכה תתאפשר לאחר סנכרון.", "Offline. Editing will resume after sync.", "Нет сети. Редактирование возобновится после синхронизации.", "لا يوجد اتصال. ستُستأنف التعديلات بعد المزامنة.")
          : feedError ? menuOpCopy(locale, "טעינת התפריט נכשלה.", "Menu refresh failed.", "Не удалось обновить меню.", "فشل تحديث القائمة.")
          : hasData ? menuOpCopy(locale, "ממתינים לסנכרון התפריט והמלאי", "Waiting for menu and stock sync", "Ожидание синхронизации меню и запасов", "بانتظار مزامنة القائمة والمخزون")
          : menuOpCopy(locale, "טוענים תפריט ומלאי", "Loading menu and stock", "Загрузка меню и запасов", "جارٍ تحميل القائمة والمخزون")}
        {online && !busy && <button type="button" className="secondary-action" onClick={() => setRetry(x => x + 1)}>{menuOpCopy(locale, "ניסיון חוזר", "Retry", "Повторить", "إعادة المحاولة")}</button>}
      </div>}
      {busy && <p role="status">{menuOpCopy(locale, "שומרים שינויים…", "Saving changes…", "Сохранение изменений…", "جارٍ حفظ التغييرات…")}</p>}
      {!locked && menus.length === 0 && <p role="status">{menuOpCopy(locale, "עדיין אין תפריטים", "No menus yet", "Меню ещё нет", "لا توجد قوائم بعد")}</p>}
      <fieldset disabled={locked || busy} style={{display: !hasData && locked ? "none" : "contents"}}>
      {translationRetry ? (
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={() => void run(
            () => cacheCatalogTranslations(translationRetry.kind, translationRetry.id, translationRetry.missingOnly),
            menuOpCopy(locale, "התרגומים נשמרו", "Translations cached", "Переводы сохранены", "تم حفظ الترجمات"),
          )}
        >
          {menuOpCopy(locale, "ניסיון תרגום חוזר", "Retry translation", "Повторить перевод", "إعادة محاولة الترجمة")}
        </button>
      ) : null}
      <h2>{menuOpCopy(locale, "תפריטים ומנות", "Menus & dishes", "Меню и блюда", "القوائم والأطباق")}</h2>
      <p className="muted-copy">
        {menuOpCopy(locale,
          "חפשו מנה, סננו לפי קטגוריה, ולחצו לפתיחת פרטים ועריכת זמינות.",
          "Search for a dish, filter by category, then expand a row to edit availability and details.",
          "Найдите блюдо, отфильтруйте по категории и откройте строку для правки.",
          "ابحثوا عن طبق، صفّوا حسب الفئة، ثم افتحوا الصف لتعديل التوفر والتفاصيل.")}
      </p>
      {stations.length > 0 ? (
        <div className="device-actions">
          {stations.map((station) => (
            <button
              key={station.id}
              type="button"
              disabled={busy}
              onClick={() => void run(async () => {
                const callable = httpsCallable(getFirebaseFunctions(), "setPreparationStationStatus");
                await callable({ stationId: station.id, status: station.status === "ACTIVE" ? "PAUSED" : "ACTIVE" });
              }, menuOpCopy(locale, "מצב התחנה עודכן", "Station status updated", "Статус станции обновлён", "تم تحديث حالة المحطة"))}
            >
              {station.name}: {station.status === "ACTIVE"
                ? menuOpCopy(locale, "פעילה", "Active", "Активна", "نشطة")
                : menuOpCopy(locale, "מושהית", "Paused", "На паузе", "متوقفة")}
            </button>
          ))}
        </div>
      ) : null}

      <div className="menu-create-bar">
        <button type="button" className={`secondary-action${createPanel === "menu" ? " is-active" : ""}`} onClick={() => toggleCreatePanel("menu")}>
          {menuOpCopy(locale, "תפריט חדש", "New menu", "Новое меню", "قائمة جديدة")}
        </button>
        <button type="button" className={`secondary-action${createPanel === "category" ? " is-active" : ""}`} disabled={!menus.length} onClick={() => toggleCreatePanel("category")}>
          {menuOpCopy(locale, "קטגוריה חדשה", "New category", "Новая категория", "فئة جديدة")}
        </button>
        <button type="button" className={`secondary-action${createPanel === "dish" ? " is-active" : ""}`} disabled={!activeCategoriesForCreate.length} onClick={() => toggleCreatePanel("dish")}>
          {menuOpCopy(locale, "מנה חדשה", "New dish", "Новое блюдо", "طبق جديد")}
        </button>
        <button type="button" className={`secondary-action${createPanel === "modifier" ? " is-active" : ""}`} disabled={!itemsInSelectedMenu.length} onClick={() => toggleCreatePanel("modifier")}>
          {menuOpCopy(locale, "תוספות", "Modifiers", "Модификаторы", "الإضافات")}
        </button>
        {!menus.length ? (
          <button
            type="button"
            className="secondary-action"
            disabled={busy || !branches.length}
            onClick={() => void run(
              async () => {
                const menuId = await seedHebrewDemoMenu();
                setSelectedMenuId(menuId);
                setSelectedCategoryId("all");
                setExpandedItemId(null);
              },
              menuOpCopy(
                locale,
                `תפריט דמו בעברית נוצר ל-${restaurant.name}.`,
                `Hebrew demo menu created for ${restaurant.name}.`,
                `Демо-меню на иврите создано для ${restaurant.name}.`,
                `تم إنشاء قائمة تجريبية بالعبرية لـ ${restaurant.name}.`,
              ),
            )}
          >
            {menuOpCopy(locale, "יצירת תפריט דמו", "Create demo menu", "Создать демо-меню", "إنشاء قائمة تجريبية")}
          </button>
        ) : null}
      </div>

      {createPanel === "menu" ? (
        <form
          className="operations-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void run(async () => {
              const menuId = await createMenu(getDb(), {
                restaurantId: restaurant.id,
                name: String(data.get("name")),
                currency: String(data.get("currency")),
                language: String(data.get("language")),
                branchIds: [],
                isDefault: menus.length === 0,
              });
              setSelectedMenuId(menuId);
              setSelectedCategoryId("all");
              setCreatePanel(null);
            }, menuOpCopy(locale, "התפריט נוצר", "Menu created", "Меню создано", "تم إنشاء القائمة"));
          }}
        >
          <h3>{menuOpCopy(locale, "תפריט חדש", "New menu", "Новое меню", "قائمة جديدة")}</h3>
          <div className="form-grid">
            <Field label={menuOpCopy(locale, "שם", "Name", "Название", "الاسم")}><input name="name" required /></Field>
            <Field label={menuOpCopy(locale, "מטבע", "Currency", "Валюта", "العملة")}><input name="currency" defaultValue={restaurant.currency} required /></Field>
            <Field label={menuOpCopy(locale, "שפה", "Language", "Язык", "اللغة")}><input name="language" defaultValue={restaurant.defaultLanguage} required /></Field>
          </div>
          <button className="primary-action" disabled={busy}>{menuOpCopy(locale, "הוספה", "Add", "Добавить", "إضافة")}</button>
        </form>
      ) : null}

      {createPanel === "category" ? (
        <form
          className="operations-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const menuId = String(data.get("menuId"));
            void run(async () => {
              const categoryId = await createMenuCategory(getDb(), {
                restaurantId: restaurant.id,
                menuId,
                name: String(data.get("name")),
                sortOrder: categories.filter((category) => category.menuId === menuId).length,
                parentCategoryId: String(data.get("parentCategoryId") ?? "") || null,
              });
              await cacheCatalogTranslations("category", categoryId);
              setSelectedMenuId(menuId);
              setSelectedCategoryId(categoryId);
              setCreatePanel(null);
            }, menuOpCopy(locale, "הקטגוריה נוצרה", "Category created", "Категория создана", "تم إنشاء الفئة"));
          }}
        >
          <h3>{menuOpCopy(locale, "קטגוריה חדשה", "New category", "Новая категория", "فئة جديدة")}</h3>
          <div className="form-grid">
            <Field label={menuOpCopy(locale, "תפריט", "Menu", "Меню", "القائمة")}>
              <select name="menuId" required defaultValue={selectedMenuId || undefined}>
                {menus.map((menu) => <option key={menu.id} value={menu.id}>{menu.name}</option>)}
              </select>
            </Field>
            <Field label={menuOpCopy(locale, "שם", "Name", "Название", "الاسم")}><input name="name" required /></Field>
            <Field label={menuOpCopy(locale, "תחת קטגוריה", "Under category", "Внутри категории", "ضمن فئة")}>
              <select name="parentCategoryId" defaultValue="">
                <option value="">{menuOpCopy(locale, "קטגוריה ראשית", "Top-level category", "Корневая категория", "فئة رئيسية")}</option>
                {categories
                  .filter((category) => category.menuId === (selectedMenuId || menus[0]?.id) && !category.parentCategoryId)
                  .map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </Field>
          </div>
          <button className="primary-action" disabled={busy || !menus.length}>{menuOpCopy(locale, "הוספה", "Add", "Добавить", "إضافة")}</button>
        </form>
      ) : null}

      {createPanel === "dish" ? (
        <MenuItemForm
          restaurant={restaurant}
          locale={locale}
          stations={stations}
          stationsReady={stationsReady}
          categories={activeCategoriesForCreate}
          defaultCategoryId={selectedCategoryId !== "all" ? selectedCategoryId : undefined}
          busy={busy}
          cacheTranslations={cacheCatalogTranslations}
          run={async (action, success) => {
            const ok = await run(action, success);
            if (ok) setCreatePanel(null);
            return ok;
          }}
        />
      ) : null}

      {createPanel === "modifier" ? (
        <ModifierForm
          restaurantId={restaurant.id}
          items={itemsInSelectedMenu}
          busy={busy}
          locale={locale}
          cacheTranslations={cacheCatalogTranslations}
          run={async (action, success) => {
            const ok = await run(action, success);
            if (ok) setCreatePanel(null);
            return ok;
          }}
        />
      ) : null}

      <div className="menu-toolbar">
        <label className="field menu-search-field">
          <span>{menuOpCopy(locale, "חיפוש מנה", "Search dishes", "Поиск блюд", "البحث عن الأطباق")}</span>
          <input
            type="search"
            value={dishQuery}
            onChange={(event) => {
              setDishQuery(event.target.value);
              setExpandedItemId(null);
            }}
            placeholder={menuOpCopy(locale, "שם, כינוי, תיאור או קטגוריה…", "Name, alias, description, or category…", "Название, псевдоним, описание или категория…", "الاسم أو الاسم البديل أو الوصف أو الفئة…")}
          />
        </label>
        <label className="field">
          <span>{menuOpCopy(locale, "תפריט", "Menu", "Меню", "القائمة")}</span>
          <select
            value={selectedMenuId}
            disabled={!menus.length}
            onChange={(event) => {
              setSelectedMenuId(event.target.value);
              setSelectedCategoryId("all");
              setExpandedItemId(null);
            }}
          >
            {!menus.length ? <option value="">{menuOpCopy(locale, "אין תפריטים", "No menus", "Нет меню", "لا توجد قوائم")}</option> : null}
            {menus
              .slice()
              .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name))
              .map((menu) => {
                const count = menuItemCounts.get(menu.id) ?? 0;
                const marks = [
                  menu.isDefault ? menuOpCopy(locale, "ברירת מחדל", "default", "по умолчанию", "افتراضي") : null,
                  menu.active ? null : menuOpCopy(locale, "כבוי", "off", "выкл.", "متوقف"),
                  menuOpCopy(locale, `${count} מנות`, `${count} dishes`, `${count} блюд`, `${count} أطباق`),
                ].filter(Boolean).join(" · ");
                return (
                  <option key={menu.id} value={menu.id}>
                    {menu.name}{marks ? ` (${marks})` : ""}
                  </option>
                );
              })}
          </select>
        </label>
        {selectedMenu ? (
          <button
            type="button"
            className="secondary-action menu-toolbar-action"
            disabled={busy}
            onClick={() => void run(
              () => setMenuActive(getDb(), selectedMenu.id, !selectedMenu.active),
              menuOpCopy(locale, "סטטוס התפריט עודכן", "Menu status updated", "Статус меню обновлён", "تم تحديث حالة القائمة"),
            )}
          >
            {selectedMenu.active
              ? menuOpCopy(locale, "כיבוי תפריט", "Disable menu", "Отключить меню", "إيقاف القائمة")
              : menuOpCopy(locale, "הפעלת תפריט", "Enable menu", "Включить меню", "تفعيل القائمة")}
          </button>
        ) : null}
        {selectedMenu && (
          <button type="button" className="secondary-action menu-toolbar-action" disabled={busy || locked}
            onClick={() => void run(completeMenuTranslations, menuOpCopy(locale, "תרגומי התפריט הושלמו", "Menu translations completed", "Переводы меню завершены", "اكتملت ترجمات القائمة"))}>
            {menuOpCopy(locale, "השלמת תרגומים חסרים", "Fill missing translations", "Дополнить переводы", "استكمال الترجمات الناقصة")}
          </button>
        )}
        <p className="menu-result-count">
          {menuOpCopy(locale, `${visibleItems.length} מנות`, `${visibleItems.length} dishes`, `${visibleItems.length} блюд`, `${visibleItems.length} أطباق`)}
        </p>
      </div>

      {!menus.length ? (
        <div className="menu-empty-state">
          <strong>{menuOpCopy(locale, "אין תפריטים עדיין", "No menus yet", "Меню ещё нет", "لا توجد قوائم بعد")}</strong>
          <p>{menuOpCopy(locale, "צרו תפריט חדש או טענו תפריט דמו כדי להתחיל.", "Create a new menu or load the demo menu to get started.", "Создайте новое меню или загрузите демо-меню, чтобы начать.", "أنشئ قائمة جديدة أو حمّل القائمة التجريبية للبدء.")}</p>
        </div>
      ) : (
        <div className="menu-browser-body">
          <aside className="menu-category-rail" aria-label={menuOpCopy(locale, "קטגוריות", "Categories", "Категории", "الفئات")}>
            <button
              type="button"
              className={`menu-category-chip${selectedCategoryId === "all" ? " is-active" : ""}`}
              onClick={() => selectCategory("all")}
            >
              <span>{menuOpCopy(locale, "הכל", "All", "Все", "الكل")}</span>
              <strong>{itemsInSelectedMenu.length}</strong>
            </button>
            {categoryRows.map(({ category, depth }) => (
              <div className={`menu-category-row${depth > 0 ? " is-child" : ""}${selectedCategoryId === category.id ? " is-active" : ""}`} key={category.id} style={depth > 0 ? { marginInlineStart: `${depth * 0.85}rem` } : undefined}>
                <button type="button" className="menu-category-chip" onClick={() => selectCategory(category.id)}>
                  <span>{category.name}{category.active ? "" : menuOpCopy(locale, " (כבוי)", " (off)", " (выкл.)", " (متوقف)")}</span>
                  <strong>{dishCountFor(category.id)}</strong>
                </button>
                <button
                  type="button"
                  className="menu-category-toggle"
                  disabled={busy}
                  aria-label={menuOpCopy(locale, `העלאת ${category.name}`, `Move ${category.name} up`, `Поднять ${category.name}`, `نقل ${category.name} لأعلى`)}
                  onClick={() => void run(
                    () => reorderMenuCategories(
                      getDb(),
                      restaurant.id,
                      selectedMenuId,
                      siblingCategoryOrder(menuCategories, selectedMenuId, category.id, -1),
                    ),
                    menuOpCopy(locale, "סדר הקטגוריות עודכן", "Category order updated", "Порядок категорий обновлён", "تم تحديث ترتيب الفئات"),
                  )}
                >
                  {menuOpCopy(locale, "למעלה", "Up", "Вверх", "أعلى")}
                </button>
                <button
                  type="button"
                  className="menu-category-toggle"
                  disabled={busy}
                  aria-label={menuOpCopy(locale, `הורדת ${category.name}`, `Move ${category.name} down`, `Опустить ${category.name}`, `نقل ${category.name} لأسفل`)}
                  onClick={() => void run(
                    () => reorderMenuCategories(
                      getDb(),
                      restaurant.id,
                      selectedMenuId,
                      siblingCategoryOrder(menuCategories, selectedMenuId, category.id, 1),
                    ),
                    menuOpCopy(locale, "סדר הקטגוריות עודכן", "Category order updated", "Порядок категорий обновлён", "تم تحديث ترتيب الفئات"),
                  )}
                >
                  {menuOpCopy(locale, "למטה", "Down", "Вниз", "أسفل")}
                </button>
                <button
                  type="button"
                  className="menu-category-toggle"
                  disabled={busy}
                  onClick={() => void run(
                    () => setMenuCategoryActive(getDb(), category.id, !category.active),
                    menuOpCopy(locale, "סטטוס הקטגוריה עודכן", "Category status updated", "Статус категории обновлён", "تم تحديث حالة الفئة"),
                  )}
                >
                  {category.active
                    ? menuOpCopy(locale, "כיבוי", "Off", "Выкл.", "إيقاف")
                    : menuOpCopy(locale, "הפעלה", "On", "Вкл.", "تفعيل")}
                </button>
              </div>
            ))}
            {selectedCategoryId !== "all" && categoryById.get(selectedCategoryId) ? (
              <form
                className="operations-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const category = categoryById.get(selectedCategoryId);
                  if (!category) return;
                  const name = String(new FormData(event.currentTarget).get("categoryName") ?? "");
                  void run(async () => {
                    await updateMenuCategoryHebrewName(getDb(), category.id, name);
                    await cacheCatalogTranslations("category", category.id);
                  }, menuOpCopy(locale, "שם הקטגוריה נשמר", "Category name saved", "Название категории сохранено", "تم حفظ اسم الفئة"));
                }}
              >
                <Field label={menuOpCopy(locale, "שם קטגוריה בעברית", "Hebrew category name", "Название категории на иврите", "اسم الفئة بالعبرية")}>
                  <input name="categoryName" defaultValue={categoryById.get(selectedCategoryId)?.name ?? ""} required />
                </Field>
                <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת קטגוריה", "Save category", "Сохранить категорию", "حفظ الفئة")}</button>
              </form>
            ) : null}
            {!menuCategories.length ? (
              <p className="muted-copy">{menuOpCopy(locale, "אין קטגוריות בתפריט זה.", "No categories in this menu.", "В этом меню нет категорий.", "لا توجد فئات في هذه القائمة.")}</p>
            ) : null}
          </aside>

          <div className="menu-dish-list" role="list">
            {!visibleItems.length ? (
              <div className="menu-empty-state">
                <strong>{menuOpCopy(locale, "לא נמצאו מנות", "No dishes match", "Блюда не найдены", "لم يتم العثور على أطباق")}</strong>
                <p>
                  {dishQuery.trim()
                    ? menuOpCopy(locale, "נסו חיפוש אחר או בחרו קטגוריה אחרת.", "Try a different search or category.", "Попробуйте другой поиск или категорию.", "جرّبوا بحثاً آخر أو فئة أخرى.")
                    : menuOpCopy(locale, "הוסיפו מנה או בחרו קטגוריה אחרת.", "Add a dish or pick another category.", "Добавьте блюдо или выберите другую категорию.", "أضيفوا طبقاً أو اختاروا فئة أخرى.")}
                </p>
              </div>
            ) : visibleItems.map((item) => {
              const expanded = expandedItemId === item.id;
              const itemStock = resolveMenuStock({ ...item, ...menuStock.items[item.id] });
              return (
                <article className={`menu-dish-row${expanded ? " is-expanded" : ""}${itemStock.available ? "" : " is-unavailable"}`} key={item.id} role="listitem">
                  <div className="menu-dish-summary">
                    {item.imageUrl ? (
                      <img className="menu-dish-thumb" src={item.imageUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="menu-dish-thumb is-empty" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      className="menu-dish-select"
                      onClick={() => setExpandedItemId(expanded ? null : item.id)}
                      aria-expanded={expanded}
                    >
                      <span className="menu-dish-title">{item.name}</span>
                      <span className="menu-dish-meta">
                        {categoryMap.get(item.categoryId) ?? "—"} · {item.price} {item.currency}
                        {item.imageUrl ? "" : ` · ${menuOpCopy(locale, "אין תמונה", "no image", "нет фото", "لا توجد صورة")}`}
                      </span>
                      <span className={`menu-availability-badge${itemStock.available ? " is-on" : ""}`}>
                        {stockLabel(itemStock.stockStatus, itemStock.stockLeft, locale)}
                      </span>
                    </button>
                    <StockStatusSelect
                      status={itemStock.stockStatus}
                      stockLeft={itemStock.stockLeft}
                      disabled={busy}
                      locale={locale}
                      onSave={(stockStatus, stockLeft) => void run(
                        () => setMenuItemStock(getDb(), item.id, { stockStatus, stockLeft }),
                        menuOpCopy(locale, "המלאי הכללי עודכן", "Global stock updated", "Общий запас обновлён", "تم تحديث المخزون العام"),
                      )}
                    />
                  </div>

                  {expanded ? (
                    <div className="menu-item-main">
                      {itemStock.hidden ? (
                        <p role="status">{menuOpCopy(locale, "המנה בארכיון. להחזרה לתפריט בחרו מצב מלאי מתאים.", "Archived. Choose a stock status to restore this dish.", "В архиве. Выберите статус наличия для возврата.", "مؤرشف. اختر حالة مخزون لاستعادة الطبق.")}</p>
                      ) : (
                        <button type="button" className="secondary-action" disabled={busy} onClick={() => {
                          if (!window.confirm(menuOpCopy(locale, "להעביר את המנה לארכיון בכל הסניפים? הזמנות קודמות יישמרו.", "Archive this dish across all branches? Previous orders will be retained.", "Архивировать блюдо во всех филиалах? Прошлые заказы сохранятся.", "أرشفة هذا الطبق في كل الفروع؟ ستُحفظ الطلبات السابقة."))) return;
                          void run(() => setMenuItemStock(getDb(), item.id, { stockStatus: "HIDDEN" }),
                            menuOpCopy(locale, "המנה הועברה לארכיון", "Dish archived", "Блюдо архивировано", "تمت أرشفة الطبق"));
                        }}>{menuOpCopy(locale, "העברה לארכיון", "Archive dish", "В архив", "أرشفة الطبق")}</button>
                      )}
                      <form className="operations-form wide" onSubmit={event => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(() => updateMenuItemDetails(getDb(), item.id, dishDetails(data)),
                          menuOpCopy(locale, "המנה נשמרה", "Dish saved", "Блюдо сохранено", "تم حفظ الطبق"));
                      }}>
                        <div className="form-grid">
                          <DishFields item={item} locale={locale} categories={categories.filter(category =>
                            category.menuId === item.menuId && (category.active || category.id === item.categoryId))} />
                        </div>
                        <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת פרטי המנה", "Save dish details", "Сохранить данные блюда", "حفظ تفاصيل الطبق")}</button>
                      </form>
                      <form className="menu-verification-row" key={JSON.stringify([item.id, item.isAlcohol])} onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(() => setMenuItemAlcohol(getDb(), item.id, data.has("isAlcohol")),
                          menuOpCopy(locale, "הגדרות ההזמנה נשמרו", "Ordering settings saved", "Настройки заказа сохранены", "تم حفظ إعدادات الطلب"));
                      }}>
                        <label><input type="checkbox" name="isAlcohol" defaultChecked={item.isAlcohol} />{menuOpCopy(locale, "מכיל אלכוהול", "Contains alcohol", "Содержит алкоголь", "يحتوي على كحول")}</label>
                        <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת הגדרות הזמנה", "Save ordering settings", "Сохранить настройки заказа", "حفظ إعدادات الطلب")}</button>
                      </form>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(async () => {
                          await updateMenuItemHebrewSource(getDb(), item.id, {
                            name: String(data.get("hebrewName") ?? ""),
                            description: String(data.get("hebrewDescription") ?? ""),
                          });
                          await cacheCatalogTranslations("dish", item.id);
                        }, menuOpCopy(locale, "המנה נשמרה", "Dish saved", "Блюдо сохранено", "تم حفظ الطبق"));
                      }}>
                        <label className="field">
                          <span>{menuOpCopy(locale, "שם למטבח (עברית)", "Kitchen name (Hebrew)", "Название для кухни (иврит)", "اسم المطبخ (بالعبرية)")}</span>
                          <input name="hebrewName" defaultValue={item.name} required maxLength={160} />
                        </label>
                        <label className="field">
                          <span>{menuOpCopy(locale, "תיאור בעברית", "Hebrew description", "Описание на иврите", "الوصف بالعبرية")}</span>
                          <input name="hebrewDescription" defaultValue={item.description} maxLength={2000} />
                        </label>
                        <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת מנה", "Save dish", "Сохранить блюдо", "حفظ الطبق")}</button>
                      </form>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(async () => setMenuItemImageUrl(getDb(), item.id, await imageValueFromForm(data, "imageUrl", item.imageUrl)), menuOpCopy(locale, "תמונת המנה נשמרה", "Dish image saved", "Фото блюда сохранено", "تم حفظ صورة الطبق"));
                      }}>
                        <ImageUploadFields key={item.imageUrl} name="imageUrl" current={item.imageUrl} locale={locale} disabled={busy} />
                        <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת תמונה", "Save image", "Сохранить фото", "حفظ الصورة")}</button>
                      </form>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(
                          async () => {
                            await setMenuItemLocalizedNames(getDb(), item.id, guestNamesFromForm(data, restaurant));
                            await cacheCatalogTranslations("dish", item.id);
                          },
                          menuOpCopy(locale, "שמות האורח נשמרו", "Guest names saved", "Имена для гостей сохранены", "تم حفظ أسماء الضيوف"),
                        );
                      }}>
                        <GuestNameFields restaurant={restaurant} locale={locale} values={item.localizedNames} />
                        <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת שמות לאורח", "Save guest names", "Сохранить имена для гостей", "حفظ أسماء الضيوف")}</button>
                      </form>
                      {stations.length > 0 ? (
                        <form className="menu-verification-row" onSubmit={(event) => {
                          event.preventDefault();
                          const stationId = String(new FormData(event.currentTarget).get("stationId") ?? "");
                          void run(async () => {
                            const callable = httpsCallable(getFirebaseFunctions(), "setMenuItemPreparationStation");
                            await callable({ menuItemId: item.id, stationId });
                          }, menuOpCopy(locale, "התחנה נשמרה", "Station saved", "Станция сохранена", "تم حفظ المحطة"));
                        }}>
                          <label>{menuOpCopy(locale, "תחנת הכנה", "Preparation station", "Станция приготовления", "محطة التحضير")}
                            <select name="stationId" required key={item.preparationStationId ?? "none"} defaultValue={item.preparationStationId ?? ""}>
                              <option value="">{menuOpCopy(locale, "בחירת תחנה", "Choose a station", "Выберите станцию", "اختر محطة")}</option>
                              {stations.map((station) => <option key={station.id} value={station.id} disabled={station.status !== "ACTIVE"}>{station.name}</option>)}
                            </select>
                          </label>
                          <button type="submit" disabled={busy}>{menuOpCopy(locale, "שמירת תחנה", "Save station", "Сохранить станцию", "حفظ المحطة")}</button>
                        </form>
                      ) : null}
                      <p>{item.preparationTimeMin}–{item.preparationTimeMax} {menuOpCopy(locale, "דקות", "min", "мин", "دقيقة")}</p>
                      <p>{item.allergens.length
                        ? `${menuOpCopy(locale, "אלרגנים", "Allergens", "Аллергены", "مسببات الحساسية")}: ${item.allergens.join(", ")}`
                        : menuOpCopy(locale, "לא הוזנו אלרגנים — אין להסיק שהמנה בטוחה", "No allergens entered — do not infer safety", "Аллергены не указаны — нельзя считать блюдо безопасным", "لم تُدخل مسببات حساسية — لا تستنتج أن الطبق آمن")}</p>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(() => setMenuItemKnowledgeVerification(getDb(), item.id, {
                          ingredientDataStatus: String(data.get("ingredientStatus")) as MenuItem["ingredientDataStatus"],
                          allergenDataStatus: String(data.get("allergenStatus")) as MenuItem["allergenDataStatus"],
                        }), menuOpCopy(locale, "סטטוס אימות הידע נשמר", "Knowledge verification saved", "Статус проверки знаний сохранён", "تم حفظ حالة التحقق من المعرفة"));
                      }}>
                        <label>{menuOpCopy(locale, "מרכיבים", "Ingredients", "Ингредиенты", "المكوّنات")}<select name="ingredientStatus" defaultValue={item.ingredientDataStatus}>{knowledgeStatusOptions(locale)}</select></label>
                        <label>{menuOpCopy(locale, "אלרגנים", "Allergens", "Аллергены", "مسببات الحساسية")}<select name="allergenStatus" defaultValue={item.allergenDataStatus}>{knowledgeStatusOptions(locale)}</select></label>
                        <button type="submit" disabled={busy}>{menuOpCopy(locale, "אימות", "Save verification", "Сохранить проверку", "حفظ التحقق")}</button>
                      </form>
                      {modifiers.filter(group => group.menuItemId === item.id).map(group => (
                        <ModifierForm key={JSON.stringify([group.id, group.options.map(option => option.id)])} group={group} restaurantId={restaurant.id} items={[item]}
                          busy={busy} locale={locale} run={run} cacheTranslations={cacheCatalogTranslations} />
                      ))}
                      <StockStatusSelect
                        status={itemStock.stockStatus}
                        stockLeft={itemStock.stockLeft}
                        disabled={busy}
                        locale={locale}
                        onSave={(stockStatus, stockLeft) => void run(
                          () => setMenuItemStock(getDb(), item.id, { stockStatus, stockLeft }),
                          menuOpCopy(locale, "המלאי בכל הסניפים עודכן", "Stock updated for every branch", "Запас во всех филиалах обновлён", "تم تحديث المخزون في كل الفروع"),
                        )}
                      />
                      <div className="branch-availability-list">
                        {branches.map((branch) => {
                          const current = branchSettings.find((setting) => setting.branchId === branch.id && setting.menuItemId === item.id);
                          const stored = menuStock.branchSettings[`${branch.id}_${item.id}`];
                          const branchStock = resolveMenuStock(
                            { ...item, ...menuStock.items[item.id] },
                            stored ?? current ?? null,
                          );
                          return (
                            <BranchMenuSettingForm
                              key={`${item.id}-${branch.id}-${branchStock.stockStatus}-${branchStock.stockLeft ?? ""}-${current?.preparationTimeMin ?? item.preparationTimeMin}-${current?.preparationTimeMax ?? item.preparationTimeMax}-${current?.additionalDelayMinutes ?? 0}`}
                              restaurantId={restaurant.id}
                              branch={branch}
                              item={item}
                              current={current}
                              stock={branchStock}
                              busy={busy}
                              locale={locale}
                              run={run}
                            />
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      )}
      </fieldset>
    </section>
  );
}

function StockStatusSelect({
  status,
  stockLeft,
  disabled,
  locale,
  onSave,
}: {
  status: MenuStockStatus;
  stockLeft: number | null;
  disabled: boolean;
  locale: string;
  onSave: (status: MenuStockStatus, stockLeft: number | null) => void;
}) {
  const [next, setNext] = useState<MenuStockStatus>(status);
  const [left, setLeft] = useState(String(stockLeft ?? 1));
  useEffect(() => {
    setNext(status);
    setLeft(String(stockLeft ?? 1));
  }, [status, stockLeft]);
  return (
    <div className="menu-stock-controls">
      <select
        aria-label={menuOpCopy(locale, "מצב מלאי", "Stock status", "Статус запаса", "حالة المخزون")}
        value={next}
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => setNext(event.target.value as MenuStockStatus)}
      >
        {MENU_STOCK_STATUSES.map((value) => (
          <option key={value} value={value}>{stockLabel(value, value === "LIMITED" ? Number(left) || 1 : null, locale)}</option>
        ))}
      </select>
      {next === "LIMITED" ? (
        <input
          aria-label={menuOpCopy(locale, "כמות שנותרה", "Remaining count", "Остаток", "الكمية المتبقية")}
          type="number"
          min="1"
          value={left}
          disabled={disabled}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setLeft(event.target.value)}
        />
      ) : null}
      <button
        type="button"
        className="secondary-action"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          onSave(next, next === "LIMITED" ? Number(left) : null);
        }}
      >
        {menuOpCopy(locale, "עדכון מלאי", "Update stock", "Обновить запас", "تحديث المخزون")}
      </button>
    </div>
  );
}

function BranchMenuSettingForm({
  restaurantId,
  branch,
  item,
  current,
  stock,
  busy,
  locale,
  run,
}: {
  restaurantId: string;
  branch: BranchProfile;
  item: MenuItem;
  current?: MenuItemBranchSetting;
  stock: { stockStatus: MenuStockStatus; stockLeft: number | null };
  busy: boolean;
  locale: string;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  return (
    <form
      className="branch-availability-row"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const stockStatus = String(data.get("stockStatus")) as MenuStockStatus;
        void run(() => setMenuItemBranchStock(getDb(), {
          restaurantId,
          branchId: branch.id,
          menuItemId: item.id,
          stockStatus,
          stockLeft: stockStatus === "LIMITED" ? Number(data.get("stockLeft")) : null,
          preparationTimeMin: Number(data.get("prepMin")),
          preparationTimeMax: Number(data.get("prepMax")),
          additionalDelayMinutes: Number(data.get("delay")),
        }), menuOpCopy(locale, `הגדרות ${branch.name} נשמרו`, `${branch.name} settings saved`, `Настройки ${branch.name} сохранены`, `تم حفظ إعدادات ${branch.name}`));
      }}
    >
      <strong>{branch.name}</strong>
      <label>
        <span>{menuOpCopy(locale, "מלאי", "Stock", "Запас", "المخزون")}</span>
        <select name="stockStatus" defaultValue={stock.stockStatus}>
          {MENU_STOCK_STATUSES.map((value) => (
            <option key={value} value={value}>{stockLabel(value, value === "LIMITED" ? stock.stockLeft : null, locale)}</option>
          ))}
        </select>
      </label>
      <label>
        <span>{menuOpCopy(locale, "נותרו", "Left", "Осталось", "متبقٍ")}</span>
        <input name="stockLeft" type="number" min="1" defaultValue={stock.stockLeft ?? 1} />
      </label>
      <label><span>{menuOpCopy(locale, "מינ׳", "Min", "Мин.", "الحد الأدنى")}</span><input name="prepMin" type="number" min="0" defaultValue={current?.preparationTimeMin ?? item.preparationTimeMin} /></label>
      <label><span>{menuOpCopy(locale, "מקס׳", "Max", "Макс.", "الحد الأقصى")}</span><input name="prepMax" type="number" min="0" defaultValue={current?.preparationTimeMax ?? item.preparationTimeMax} /></label>
      <label><span>{menuOpCopy(locale, "עיכוב", "Delay", "Задержка", "التأخير")}</span><input name="delay" type="number" min="0" defaultValue={current?.additionalDelayMinutes ?? 0} /></label>
      <button disabled={busy}>{menuOpCopy(locale, "שמירה", "Save", "Сохранить", "حفظ")}</button>
    </form>
  );
}

function ProfileEditor({ restaurant, busy, locale, run, message, error }: {
  restaurant: RestaurantProfile;
  busy: boolean;
  locale: string;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
  message: string | null;
  error: string | null;
}) {
  return (
    <section className="operations-section">
      <Notice message={message} error={error} />
      <h2>{menuOpCopy(locale, "פרופיל המסעדה", "Restaurant profile", "Профиль ресторана", "ملف المطعم")}</h2>
      <form
        className="profile-form"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void run(() => updateRestaurantProfile(getDb(), restaurant.id, {
            name: String(data.get("name")),
            conceptDescription: String(data.get("concept")),
            cuisineTypes: csv(data.get("cuisines")),
            serviceStyle: String(data.get("serviceStyle")),
            priceLevel: Number(data.get("priceLevel")),
            targetAudience: String(data.get("audience")),
            atmosphereTags: csv(data.get("atmosphere")),
            contactEmail: String(data.get("email")),
            phone: String(data.get("phone")),
            website: String(data.get("website")),
            timezone: String(data.get("timezone")),
            defaultLanguage: String(data.get("language")),
            voiceStartLanguage: String(data.get("voiceStartLanguage")),
            supportedLanguages: csv(data.get("languages")),
            currency: String(data.get("currency")),
            operatingMode: String(data.get("mode")) as RestaurantProfile["operatingMode"],
            active: data.get("active") === "on",
            orderingEnabled: data.get("orderingEnabled") === "on",
            voiceEnabled: data.get("voiceEnabled") === "on",
            storeTranscripts: data.get("storeTranscripts") === "on",
            transcriptRetentionDays: normalizeTranscriptRetentionDays(Number(data.get("retention"))),
          }), menuOpCopy(locale, "פרופיל המסעדה נשמר", "Restaurant profile saved", "Профиль ресторана сохранён", "تم حفظ ملف المطعم"));
        }}
      >
        <Field label={menuOpCopy(locale, "שם המסעדה", "Restaurant name", "Название ресторана", "اسم المطعم")}><input name="name" defaultValue={restaurant.name} required /></Field>
        <Field label={menuOpCopy(locale, "קונספט ותיאור", "Concept and description", "Концепция и описание", "المفهوم والوصف")}><textarea name="concept" defaultValue={restaurant.conceptDescription} rows={4} /></Field>
        <Field label={menuOpCopy(locale, "סוגי מטבח (מופרדים בפסיק)", "Cuisine types (comma separated)", "Типы кухни (через запятую)", "أنواع المطبخ (مفصولة بفاصلة)")}><input name="cuisines" defaultValue={restaurant.cuisineTypes.join(", ")} /></Field>
        <Field label={menuOpCopy(locale, "סגנון שירות", "Service style", "Стиль обслуживания", "أسلوب الخدمة")}><select name="serviceStyle" defaultValue={restaurant.serviceStyle}><option value="CASUAL_DINING">{menuOpCopy(locale, "מסעדה רגילה", "Casual dining", "Повседневный ресторан", "مطعم عادي")}</option><option value="FINE_DINING">{menuOpCopy(locale, "מסעדת יוקרה", "Fine dining", "Изысканный ресторан", "مطعم راقٍ")}</option><option value="FAST_CASUAL">{menuOpCopy(locale, "מהיר-קז'ואל", "Fast casual", "Фаст-кэжуал", "سريع غير رسمي")}</option><option value="CAFE">{menuOpCopy(locale, "בית קפה", "Cafe", "Кафе", "مقهى")}</option></select></Field>
        <Field label={menuOpCopy(locale, "רמת מחיר (1–4)", "Price level (1–4)", "Уровень цен (1–4)", "مستوى السعر (1–4)")}><input name="priceLevel" type="number" min="1" max="4" defaultValue={restaurant.priceLevel} /></Field>
        <Field label={menuOpCopy(locale, "קהל יעד", "Target audience", "Целевая аудитория", "الجمهور المستهدف")}><input name="audience" defaultValue={restaurant.targetAudience} /></Field>
        <Field label={menuOpCopy(locale, "אווירה ותגיות", "Atmosphere tags", "Атмосфера и теги", "الأجواء والوسوم")}><input name="atmosphere" defaultValue={restaurant.atmosphereTags.join(", ")} /></Field>
        <Field label={menuOpCopy(locale, "אימייל", "Email", "Эл. почта", "البريد الإلكتروني")}><input name="email" type="email" defaultValue={restaurant.contactEmail} /></Field>
        <Field label={menuOpCopy(locale, "טלפון", "Phone", "Телефон", "الهاتف")}><input name="phone" defaultValue={restaurant.phone} /></Field>
        <Field label={menuOpCopy(locale, "אתר", "Website", "Сайт", "الموقع الإلكتروني")}><input name="website" defaultValue={restaurant.website} /></Field>
        <Field label={menuOpCopy(locale, "אזור זמן", "Timezone", "Часовой пояс", "المنطقة الزمنية")}><input name="timezone" defaultValue={restaurant.timezone} /></Field>
        <Field label={menuOpCopy(locale, "שפת ברירת מחדל (כללית)", "Default language (general)", "Язык по умолчанию (общий)", "اللغة الافتراضية (عام)")}><input name="language" defaultValue={restaurant.defaultLanguage} /></Field>
        <Field label={menuOpCopy(locale, "שפות נתמכות", "Supported languages", "Поддерживаемые языки", "اللغات المدعومة")}><input name="languages" defaultValue={restaurant.supportedLanguages.join(", ")} /></Field>
        <Field label={menuOpCopy(locale, "שפת פתיחת שיחה קולית", "Voice conversation start language", "Язык начала голосового разговора", "لغة بدء المحادثة الصوتية")}>
          <select name="voiceStartLanguage" defaultValue={restaurant.voiceStartLanguage || restaurant.defaultLanguage}>
            {voiceStartLanguageOptions(restaurant).map((option) => (
              <option key={option.code} value={option.code}>{catalogLanguageLabel(option, locale)}</option>
            ))}
          </select>
        </Field>
        <p className="field-help">{menuOpCopy(
          locale,
          "זו השפה שבה GAIA תפתח את השיחה הקולית (ברכה ראשונה), עד שהאורח יבקש במפורש לעבור לשפה אחרת. חייבת להיות אחת מהשפות הנתמכות.",
          "GAIA opens Live Voice in this language (first greeting) until the guest explicitly asks to switch. Must be one of the supported languages.",
          "GAIA начинает голосовой разговор на этом языке (первое приветствие), пока гость явно не попросит сменить язык. Должен быть одним из поддерживаемых языков.",
          "تفتح GAIA المحادثة الصوتية بهذه اللغة (التحية الأولى) حتى يطلب الضيف صراحة التبديل. يجب أن تكون إحدى اللغات المدعومة.",
        )}</p>
        <Field label={menuOpCopy(locale, "מטבע", "Currency", "Валюта", "العملة")}><input name="currency" defaultValue={restaurant.currency} /></Field>
        <Field label={menuOpCopy(locale, "מצב הפעלה", "Operating mode", "Режим работы", "وضع التشغيل")}><select name="mode" defaultValue={restaurant.operatingMode}><option value="SIMULATION">{menuOpCopy(locale, "סימולציה", "Simulation", "Симуляция", "محاكاة")}</option><option value="PILOT">{menuOpCopy(locale, "פיילוט", "Pilot", "Пилот", "تجريبي")}</option><option value="PRODUCTION">{menuOpCopy(locale, "ייצור", "Production", "Продакшен", "إنتاج")}</option></select></Field>
        <label className="checkbox-field"><input name="active" type="checkbox" defaultChecked={restaurant.active} />{menuOpCopy(locale, "המסעדה פעילה", "Restaurant active", "Ресторан активен", "المطعم نشط")}</label>
        <label className="checkbox-field"><input name="orderingEnabled" type="checkbox" defaultChecked={restaurant.orderingEnabled} />{menuOpCopy(locale, "הזמנות פעילות", "Ordering enabled", "Заказы включены", "الطلبات مفعّلة")}</label>
        <label className="checkbox-field"><input name="voiceEnabled" type="checkbox" defaultChecked={restaurant.voiceEnabled} />{menuOpCopy(locale, "שיחה קולית פעילה", "Voice enabled", "Голос включён", "الصوت مفعّل")}</label>
        <label className="checkbox-field"><input name="storeTranscripts" type="checkbox" defaultChecked={restaurant.storeTranscripts} />{menuOpCopy(locale, "שמירת תמלילי צ'אט וקול", "Store guest chat and voice transcripts", "Сохранять расшифровки чата и голоса", "حفظ نصوص الدردشة والصوت")}</label>
        <p className="field-help">{menuOpCopy(
          locale,
          "כשהאפשרות כבויה, השיחה והקול מעובדים כדי לתת שירות, אבל התמליל לא נשמר אחרי הטיפול. אודיו גולמי אינו נשמר.",
          "When disabled, chat and voice are processed to provide service, but transcripts are not kept after that turn. Raw microphone audio is not stored.",
          "Когда опция выключена, чат и голос обрабатываются для обслуживания, но расшифровка после хода не хранится. Сырой звук микрофона не сохраняется.",
          "عند التعطيل تُعالَج الدردشة والصوت لتقديم الخدمة، لكن النص لا يُحفظ بعد تلك الجولة. لا يُحفظ صوت الميكروفون الخام.",
        )}</p>
        <Field label={menuOpCopy(locale, "שמירת תמלילי צ'אט וקול (ימים)", "Keep guest chat and voice transcripts for (days)", "Хранить расшифровки чата и голоса (дни)", "الاحتفاظ بنصوص الدردشة والصوت (أيام)")}>
          <input name="retention" type="number" min="1" max="365" defaultValue={restaurant.transcriptRetentionDays} />
        </Field>
        <button className="primary-action" disabled={busy}>{menuOpCopy(locale, "שמירה", "Save", "Сохранить", "حفظ")}</button>
      </form>
    </section>
  );
}

function dishDetails(data: FormData) {
  return {
    categoryId: String(data.get("categoryId")),
    price: Number(data.get("price")),
    aliases: csv(data.get("aliases")),
    ingredients: csv(data.get("ingredients")),
    allergens: data.getAll("allergens").map(String),
    mayContain: data.getAll("mayContain").map(String),
    dietaryTags: data.getAll("dietary").map(String),
    courseType: String(data.get("course")),
    flavorTags: csv(data.get("flavors")),
    recommendationTags: csv(data.get("recommendations")),
    spiceLevel: String(data.get("spice")) as MenuItem["spiceLevel"],
    portionDescription: String(data.get("portion")),
    servesPeople: Number(data.get("serves")),
    preparationTimeMin: Number(data.get("prepMin")),
    preparationTimeMax: Number(data.get("prepMax")),
    quickPreparation: data.has("quick"),
  };
}

function DishFields({ locale, categories, preferredCategoryId, item }: {
  locale: string;
  categories: MenuCategory[];
  preferredCategoryId?: string;
  item?: MenuItem;
}) {
  const allergens = Object.keys(MESSAGES.en.guest.allergenLabels);
  const dietary = ["vegan", "vegetarian", "gluten-free", "dairy", "fish", "pescatarian"];
  const courses = ["starter", "main", "dessert", "drink"];
  const legacy = menuOpCopy(locale, "ערך ישן לתיקון", "Legacy value to correct", "Устаревшее значение", "قيمة قديمة للتصحيح");
  function choices(name: string, label: string, ids: string[], selected: string[] = []) {
    return <fieldset>
      <legend>{label}</legend>
      {ids.map(id => <label key={id}>
        <input name={name} type="checkbox" value={id} defaultChecked={selected.includes(id)} />
        {name === "dietary" ? id : allergenName(locale, id)}
      </label>)}
      {selected.filter(id => !ids.includes(id)).map(id => <label key={id}>
        <input name={name} type="checkbox" value={id} defaultChecked />{legacy}: {id}
      </label>)}
    </fieldset>;
  }
  return <>
        <Field label={menuOpCopy(locale, "קטגוריה", "Category", "Категория", "الفئة")}>
          <select name="categoryId" required defaultValue={item?.categoryId ?? preferredCategoryId}>
            {categories.map((category) => {
              const parentName = category.parentCategoryId
                ? categories.find((row) => row.id === category.parentCategoryId)?.name
                : "";
              return <option key={category.id} value={category.id}>{parentName ? `${parentName} / ${category.name}` : category.name}</option>;
            })}
          </select>
        </Field>
        <Field label={menuOpCopy(locale, "מחיר", "Price", "Цена", "السعر")}><input name="price" type="number" min="0" step="0.01" defaultValue={item?.price} required /></Field>
        <Field label={menuOpCopy(locale, "שמות חלופיים", "Aliases", "Псевдонимы", "الأسماء البديلة")}><input name="aliases" defaultValue={item?.aliases?.join(", ")} /></Field>
        <Field label={menuOpCopy(locale, "מרכיבים", "Ingredients", "Ингредиенты", "المكوّنات")}><input name="ingredients" defaultValue={item?.ingredients?.join(", ")} /></Field>
        {choices("allergens", menuOpCopy(locale, "אלרגנים", "Allergens", "Аллергены", "مسببات الحساسية"), allergens, item?.allergens)}
        {choices("mayContain", menuOpCopy(locale, "עלול להכיל", "May contain", "Может содержать", "قد يحتوي على"), allergens, item?.mayContain)}
        {choices("dietary", menuOpCopy(locale, "תגיות תזונה", "Dietary tags", "Диетические теги", "وسوم النظام الغذائي"), dietary, item?.dietaryTags)}
        <Field label={menuOpCopy(locale, "סוג מנה", "Course", "Тип блюда", "نوع الطبق")}>
          <select name="course" defaultValue={item?.courseType ?? ""}>
            <option value="">{menuOpCopy(locale, "ללא סוג", "No course", "Без типа", "بدون نوع")}</option>
            {item?.courseType && !courses.includes(item.courseType) && <option value={item.courseType}>{legacy}: {item.courseType}</option>}
            {courses.map(course => <option key={course} value={course}>{course}</option>)}
          </select>
        </Field>
        <Field label={menuOpCopy(locale, "טעמים", "Flavor tags", "Вкусовые теги", "وسوم النكهة")}><input name="flavors" defaultValue={item?.flavorTags?.join(", ")} /></Field>
        <Field label={menuOpCopy(locale, "מתאים להמלצה", "Recommendation tags", "Теги рекомендаций", "وسوم التوصية")}><input name="recommendations" defaultValue={item?.recommendationTags?.join(", ")} placeholder="kids, sharing, popular" /></Field>
        <Field label={menuOpCopy(locale, "חריפות", "Spice", "Острота", "الحرارة")}><select name="spice" defaultValue={item?.spiceLevel}><option value="NONE">{menuOpCopy(locale, "ללא", "None", "Нет", "بدون")}</option><option value="MILD">{menuOpCopy(locale, "עדין", "Mild", "Слабая", "خفيف")}</option><option value="MEDIUM">{menuOpCopy(locale, "בינוני", "Medium", "Средняя", "متوسط")}</option><option value="HOT">{menuOpCopy(locale, "חריף", "Hot", "Острая", "حار")}</option><option value="VERY_HOT">{menuOpCopy(locale, "חריף מאוד", "Very hot", "Очень острая", "حار جداً")}</option></select></Field>
        <Field label={menuOpCopy(locale, "תיאור מנה/גודל", "Portion", "Порция", "الحصة")}><input name="portion" defaultValue={item?.portionDescription} /></Field>
        <Field label={menuOpCopy(locale, "מספר סועדים", "Serves", "Порций", "عدد الأشخاص")}><input name="serves" type="number" min="1" defaultValue={item?.servesPeople ?? 1} /></Field>
        <Field label={menuOpCopy(locale, "זמן הכנה מינימלי", "Prep min", "Мин. время готовки", "الحد الأدنى للتحضير")}><input name="prepMin" type="number" min="0" defaultValue={item?.preparationTimeMin ?? 10} /></Field>
        <Field label={menuOpCopy(locale, "זמן הכנה מקסימלי", "Prep max", "Макс. время готовки", "الحد الأقصى للتحضير")}><input name="prepMax" type="number" min="0" defaultValue={item?.preparationTimeMax ?? 15} /></Field>
      <label className="checkbox-field"><input name="quick" defaultChecked={item?.quickPreparation} type="checkbox" />{menuOpCopy(locale, "הכנה מהירה", "Quick preparation", "Быстрое приготовление", "تحضير سريع")}</label>
  </>;
}

function MenuItemForm({ restaurant, categories, stations, stationsReady, defaultCategoryId, busy, locale, run, cacheTranslations }: {
  restaurant: RestaurantProfile;
  categories: MenuCategory[];
  stations: Array<{ id: string; name: string; status: "ACTIVE" | "PAUSED" }>;
  stationsReady: boolean;
  defaultCategoryId?: string;
  busy: boolean;
  locale: string;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
  cacheTranslations: (kind: "category" | "dish" | "option", id: string) => Promise<void>;
}) {
  const preferredCategoryId = defaultCategoryId && categories.some((category) => category.id === defaultCategoryId)
    ? defaultCategoryId
    : categories[0]?.id;
  return (
    <form
      className="operations-form wide"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const category = categories.find((row) => row.id === data.get("categoryId"));
        if (!category) return;
        const preparationStationId = String(data.get("preparationStationId") ?? "");
        if (!preparationStationId) return;
        const station = stations.find((row) => row.id === preparationStationId);
        void run(async () => {
          const itemId = await createMenuItem(getDb(), {
            restaurantId: restaurant.id,
            menuId: category.menuId,
            ...dishDetails(data),
            name: String(data.get("name")),
            localizedNames: guestNamesFromForm(data, restaurant),
            description: String(data.get("description")),
            currency: restaurant.currency,
            imageUrl: await imageValueFromForm(data, "imageUrl"),
            ingredientDataStatus: String(data.get("ingredientDataStatus") ?? "UNKNOWN") as MenuItem["ingredientDataStatus"],
            allergenDataStatus: String(data.get("allergenDataStatus") ?? "UNKNOWN") as MenuItem["allergenDataStatus"],
            pairingItemIds: [],
            isAlcohol: data.has("isAlcohol"),
            kitchenStation: station?.name ?? "",
            preparationStationId,
            available: true,
          });
          const callable = httpsCallable(getFirebaseFunctions(), "setMenuItemPreparationStation");
          await callable({ menuItemId: itemId, stationId: preparationStationId });
          await cacheTranslations("dish", itemId);
        }, menuOpCopy(locale, "המנה נוצרה", "Dish created", "Блюдо создано", "تم إنشاء الطبق"));
      }}
    >
      <h3>{menuOpCopy(locale, "מנה חדשה", "New dish", "Новое блюдо", "طبق جديد")}</h3>
      <div className="form-grid">
        <Field label={menuOpCopy(locale, "שם למטבח (עברית)", "Kitchen name (Hebrew)", "Название для кухни (иврит)", "اسم المطبخ (بالعبرية)")}><input name="name" required /></Field>
        <GuestNameFields restaurant={restaurant} locale={locale} />
        <DishFields locale={locale} categories={categories} preferredCategoryId={preferredCategoryId} />
        <Field label={menuOpCopy(locale, "תיאור", "Description", "Описание", "الوصف")}><input name="description" /></Field>
        <ImageUploadFields name="imageUrl" locale={locale} disabled={busy} />
        <Field label={menuOpCopy(locale, "אימות נתוני מרכיבים", "Ingredient data verification", "Проверка данных об ингредиентах", "التحقق من بيانات المكوّنات")}><select name="ingredientDataStatus" defaultValue="UNKNOWN">{knowledgeStatusOptions(locale)}</select></Field>
        <Field label={menuOpCopy(locale, "אימות נתוני אלרגנים", "Allergen data verification", "Проверка данных об аллергенах", "التحقق من بيانات مسببات الحساسية")}><select name="allergenDataStatus" defaultValue="UNKNOWN">{knowledgeStatusOptions(locale)}</select></Field>
        <label><input type="checkbox" name="isAlcohol" />{menuOpCopy(locale, "מכיל אלכוהול", "Contains alcohol", "Содержит алкоголь", "يحتوي على كحول")}</label>
        <Field label={menuOpCopy(locale, "תחנת הכנה", "Preparation station", "Станция приготовления", "محطة التحضير")}>
          <select name="preparationStationId" required defaultValue="">
            <option value="">{menuOpCopy(locale, "בחירת תחנה", "Choose a station", "Выберите станцию", "اختر محطة")}</option>
            {stations.filter((row) => row.status === "ACTIVE").map((row) => (
              <option key={row.id} value={row.id}>{row.name}</option>
            ))}
          </select>
        </Field>
        {stationsReady && stations.every((row) => row.status !== "ACTIVE") ? <p role="status">{menuOpCopy(locale, "אין תחנת הכנה פעילה. הוסיפו או הפעילו תחנה לפני יצירת מנה.", "No active preparation station. Add or resume a station before creating a dish.", "Нет активной станции приготовления. Добавьте или возобновите станцию перед созданием блюда.", "لا توجد محطة تحضير نشطة. أضيفوا محطة أو أعيدوا تشغيلها قبل إنشاء طبق.")}</p> : null}
      </div>
      <button className="primary-action" disabled={busy || !categories.length || !stationsReady || stations.every((row) => row.status !== "ACTIVE")}>
        {menuOpCopy(locale, "הוספת מנה", "Add dish", "Добавить блюдо", "إضافة طبق")}
      </button>
    </form>
  );
}

function ModifierForm({ restaurantId, items, busy, locale, run, cacheTranslations, group }: {
  group?: ModifierGroup;
  restaurantId: string;
  items: MenuItem[];
  busy: boolean;
  locale: string;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
  cacheTranslations: (kind: "category" | "dish" | "option", id: string, missingOnly?: boolean) => Promise<void>;
}) {
  const [optionRows, setOptionRows] = useState(() => group?.options.map(option => option.id) ?? ["0"]);
  const nextRow = useRef(1);
  return (
    <form
      className="operations-form wide"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const options = optionRows.map(row => {
          const existing = group?.options.find(option => option.id === row);
          const name = String(data.get("option-" + row)).trim();
          return {
            id: group ? row : crypto.randomUUID(),
            name,
            priceDelta: Number(data.get("price-" + row)),
            available: existing?.available ?? true,
            ...(existing?.name === name && existing.localizedNames ? { localizedNames: existing.localizedNames } : {}),
          };
        });
        const details = {
          name: String(data.get("name")).trim(),
          required: data.has("required"),
          minSelections: Number(data.get("min")),
          maxSelections: Number(data.get("max")),
          options,
        };
        void run(async () => {
          if (group) {
            await updateModifierGroup(getDb(), group.id, details);
            if (group.name !== details.name || options.some(option => !group.options.some(old => old.id === option.id && old.name === option.name))) {
              await cacheTranslations("option", group.id, true);
            }
          } else {
            const groupId = await createModifierGroup(getDb(), { restaurantId, menuItemId: String(data.get("itemId")), ...details });
            await cacheTranslations("option", groupId);
          }
        }, group ? menuOpCopy(locale, "הקבוצה נשמרה", "Group saved", "Группа сохранена", "تم حفظ المجموعة")
          : menuOpCopy(locale, "קבוצת השינויים נוצרה", "Modifier group created", "Группа модификаторов создана", "تم إنشاء مجموعة الإضافات"));
      }}
    >
      <h3>{menuOpCopy(locale, "תוספות ושינויים", "Modifiers", "Модификаторы", "الإضافات والتعديلات")}</h3>
      <div className="form-grid">
        {!group && <Field label={menuOpCopy(locale, "מנה", "Dish", "Блюдо", "الطبق")}><select name="itemId" required>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
        <Field label={menuOpCopy(locale, "שם הקבוצה", "Group name", "Название группы", "اسم المجموعة")}><input name="name" defaultValue={group?.name} placeholder={menuOpCopy(locale, "בחירת תוספת", "Choose a side", "Выберите дополнение", "اختر إضافة")} required /></Field>
        {optionRows.map((row, index) => <fieldset key={row}>
          <legend>{menuOpCopy(locale, "אפשרות", "Option", "Вариант", "خيار")} {index + 1}</legend>
          <Field label={menuOpCopy(locale, "שם התוספת", "Option name", "Название варианта", "اسم الخيار")}><input name={"option-" + row} defaultValue={group?.options.find(option => option.id === row)?.name} required pattern=".*\S.*" /></Field>
          <Field label={menuOpCopy(locale, "תוספת מחיר", "Extra price", "Доплата", "سعر إضافي")}><input name={"price-" + row} type="number" min="0" step="0.01" defaultValue={group?.options.find(option => option.id === row)?.priceDelta ?? 0} required /></Field>
          {optionRows.length > 1 && <button type="button" onClick={() => setOptionRows(rows => rows.filter(id => id !== row))}>{menuOpCopy(locale, "הסרה", "Remove", "Удалить", "إزالة")}</button>}
        </fieldset>)}
        <button type="button" onClick={() => {
          const id = group ? crypto.randomUUID() : String(nextRow.current++);
          setOptionRows(rows => [...rows, id]);
        }}>{menuOpCopy(locale, "הוספת אפשרות", "Add option", "Добавить вариант", "إضافة خيار")}</button>
        <Field label={menuOpCopy(locale, "מינימום בחירות", "Minimum", "Минимум", "الحد الأدنى")}><input name="min" type="number" min="0" defaultValue={group?.minSelections ?? 0} /></Field>
        <Field label={menuOpCopy(locale, "מקסימום בחירות", "Maximum", "Максимум", "الحد الأقصى")}><input name="max" type="number" min="1" defaultValue={group?.maxSelections ?? 1} /></Field>
      </div>
      <label className="checkbox-field"><input name="required" type="checkbox" defaultChecked={group?.required} />{menuOpCopy(locale, "בחירה חובה", "Required", "Обязательно", "إلزامي")}</label>
      <button className="primary-action" disabled={busy || !items.length}>{group ? menuOpCopy(locale, "שמירת קבוצה", "Save group", "Сохранить группу", "حفظ المجموعة") : menuOpCopy(locale, "הוספת קבוצה", "Add group", "Добавить группу", "إضافة مجموعة")}</button>
    </form>
  );
}
