import {
  createMenu,
  createMenuCategory,
  createMenuItem,
  createModifierGroup,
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
import { LOCALES, type Locale } from "@voice-iot-waiter/i18n";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useRef, useState } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";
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
  { code: "he", labelHe: "עברית", labelEn: "Hebrew" },
  { code: "en", labelHe: "אנגלית", labelEn: "English" },
  { code: "fr", labelHe: "צרפתית", labelEn: "French" },
  { code: "ru", labelHe: "רוסית", labelEn: "Russian" },
  { code: "ar", labelHe: "ערבית", labelEn: "Arabic" },
  { code: "es", labelHe: "ספרדית", labelEn: "Spanish" },
  { code: "de", labelHe: "גרמנית", labelEn: "German" },
] as const;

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
    return known ?? { code, labelHe: code, labelEn: code };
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

function stockLabel(status: MenuStockStatus, stockLeft: number | null, he: boolean, ru: boolean): string {
  if (status === "LIMITED") {
    const count = stockLeft ?? 0;
    return ru ? `Осталось ${count}` : he ? `נותרו ${count}` : `Only ${count} left`;
  }
  if (status === "OUT_OF_STOCK") return ru ? "Нет в наличии" : he ? "אזל" : "Out of stock";
  if (status === "HIDDEN") return ru ? "Скрыто" : he ? "מוסתר" : "Hidden";
  return ru ? "В наличии" : he ? "זמין" : "Available";
}

function guestNamesFromForm(data: FormData, restaurant: RestaurantProfile): Record<string, string> {
  const names: Record<string, string> = {};
  for (const code of guestNameLanguageCodes(restaurant)) {
    names[code] = String(data.get(`guestName-${code}`) ?? "");
  }
  return sanitizeLocalizedNames(names);
}

function GuestNameFields({ restaurant, he, values }: {
  restaurant: RestaurantProfile;
  he: boolean;
  values?: Record<string, string>;
}) {
  const codes = guestNameLanguageCodes(restaurant);
  if (!codes.length) return null;
  return (
    <>
      {codes.map((code) => {
        const known = VOICE_START_LANGUAGE_CATALOG.find((option) => option.code === code);
        const label = known ? (he ? known.labelHe : known.labelEn) : code;
        return (
          <label className="field" key={code}>
            <span>{he ? `שם לאורח · ${label}` : `Guest name · ${label}`}</span>
            <input name={`guestName-${code}`} defaultValue={values?.[code] ?? ""} maxLength={160} />
          </label>
        );
      })}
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

export function RestaurantOperations({ mode, restaurant, branches, locale }: Props) {
  const he = locale === "he";
  const ru = locale === "ru";
  const [menus, setMenus] = useState<Menu[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [modifiers, setModifiers] = useState<ModifierGroup[]>([]);
  const [branchSettings, setBranchSettings] = useState<MenuItemBranchSetting[]>([]);
  const [menuStock, setMenuStock] = useState<MenuStockMaps>({ items: {}, branchSettings: {} });
  const [stations, setStations] = useState<Array<{ id: string; name: string; status: "ACTIVE" | "PAUSED" }>>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dishQuery, setDishQuery] = useState("");
  const [selectedMenuId, setSelectedMenuId] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [createPanel, setCreatePanel] = useState<null | "menu" | "category" | "dish" | "modifier">(null);
  const [translationRetry, setTranslationRetry] = useState<null | { kind: "category" | "dish" | "option"; id: string }>(null);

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
    if (!stationBranchId || !online) return;
    let active = true;
    const callable = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Array<{ id: string; name: string; status: "ACTIVE" | "PAUSED" }> }>(getFirebaseFunctions(), "listPreparationStations");
    void callable({ restaurantId: restaurant.id, branchId: stationBranchId })
      .then((result) => { if (active) setStations(result.data.stations); })
      .catch(() => { if (active) setStations([]); });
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
      setError(reason instanceof Error ? reason.message : "Unable to save");
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function cacheCatalogTranslations(kind: "category" | "dish" | "option", id: string) {
    const callable = httpsCallable(getFirebaseFunctions(), "cacheMenuCatalogTranslations");
    try {
      await callable({ restaurantId: restaurant.id, kind, id });
      setTranslationRetry(null);
    } catch (reason) {
      setTranslationRetry({ kind, id });
      throw new Error(
        reason instanceof Error
          ? reason.message
          : (he ? "התרגום נכשל. העברית נשמרה. אפשר לנסות שוב." : "Translation failed. Hebrew was kept. You can retry."),
      );
    }
  }

  async function seedHebrewDemoMenu() {
    if (!branches.length) {
      throw new Error(he ? "נדרש לפחות סניף אחד פעיל כדי ליצור תפריט בדיקות." : "At least one branch is required to create a demo menu.");
    }
    const db = getDb();
    const restaurantLabel = restaurant.name.trim() || (he ? "המסעדה" : "Restaurant");
    const demoMenuName = he ? `תפריט דמו ${restaurantLabel}` : `Demo menu ${restaurantLabel}`;
    const signatureBurgerName = he ? `המבורגר ${restaurantLabel}` : `${restaurantLabel} burger`;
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
    return <>{!online && <p role="alert">{he ? "אין חיבור. השמירה מושבתת." : "Offline. Saving is disabled."}</p>}<ProfileEditor restaurant={restaurant} busy={busy || locked} he={he} run={run} message={message} error={error} /></>;
  }

  return (
    <section className="operations-section menu-browser">
      <Notice message={message} error={error} />
      {locked && <div role={feedError || !online ? "alert" : "status"}>
        {!online ? (he ? "אין חיבור. העריכה תתאפשר לאחר סנכרון." : "Offline. Editing will resume after sync.")
          : feedError ? (he ? "טעינת התפריט נכשלה." : "Menu refresh failed.")
          : hasData ? (he ? "ממתינים לסנכרון התפריט והמלאי" : "Waiting for menu and stock sync")
          : (he ? "טוענים תפריט ומלאי" : "Loading menu and stock")}
        {online && !busy && <button type="button" className="secondary-action" onClick={() => setRetry(x => x + 1)}>{he ? "ניסיון חוזר" : "Retry"}</button>}
      </div>}
      {busy && <p role="status">{he ? "שומרים שינויים…" : "Saving changes…"}</p>}
      {!locked && menus.length === 0 && <p role="status">{he ? "עדיין אין תפריטים" : "No menus yet"}</p>}
      <fieldset disabled={locked || busy} style={{display: !hasData && locked ? "none" : "contents"}}>
      {translationRetry ? (
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={() => void run(
            () => cacheCatalogTranslations(translationRetry.kind, translationRetry.id),
            he ? "התרגומים נשמרו" : "Translations cached",
          )}
        >
          {he ? "ניסיון תרגום חוזר" : "Retry translation"}
        </button>
      ) : null}
      <h2>{he ? "תפריטים ומנות" : "Menus & dishes"}</h2>
      <p className="muted-copy">
        {he
          ? "חפשו מנה, סננו לפי קטגוריה, ולחצו לפתיחת פרטים ועריכת זמינות."
          : "Search for a dish, filter by category, then expand a row to edit availability and details."}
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
              }, he ? "מצב התחנה עודכן" : "Station status updated")}
            >
              {station.name}: {station.status === "ACTIVE" ? (he ? "פעילה" : "Active") : (he ? "מושהית" : "Paused")}
            </button>
          ))}
        </div>
      ) : null}

      <div className="menu-create-bar">
        <button type="button" className={`secondary-action${createPanel === "menu" ? " is-active" : ""}`} onClick={() => toggleCreatePanel("menu")}>
          {he ? "תפריט חדש" : "New menu"}
        </button>
        <button type="button" className={`secondary-action${createPanel === "category" ? " is-active" : ""}`} disabled={!menus.length} onClick={() => toggleCreatePanel("category")}>
          {he ? "קטגוריה חדשה" : "New category"}
        </button>
        <button type="button" className={`secondary-action${createPanel === "dish" ? " is-active" : ""}`} disabled={!activeCategoriesForCreate.length} onClick={() => toggleCreatePanel("dish")}>
          {he ? "מנה חדשה" : "New dish"}
        </button>
        <button type="button" className={`secondary-action${createPanel === "modifier" ? " is-active" : ""}`} disabled={!itemsInSelectedMenu.length} onClick={() => toggleCreatePanel("modifier")}>
          {he ? "תוספות" : "Modifiers"}
        </button>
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
            he
              ? `תפריט דמו בעברית נוצר ל-${restaurant.name}.`
              : `Hebrew demo menu created for ${restaurant.name}.`,
          )}
        >
          {he ? "יצירת תפריט דמו" : "Create demo menu"}
        </button>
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
            }, he ? "התפריט נוצר" : "Menu created");
          }}
        >
          <h3>{he ? "תפריט חדש" : "New menu"}</h3>
          <div className="form-grid">
            <Field label={he ? "שם" : "Name"}><input name="name" required /></Field>
            <Field label={he ? "מטבע" : "Currency"}><input name="currency" defaultValue={restaurant.currency} required /></Field>
            <Field label={he ? "שפה" : "Language"}><input name="language" defaultValue={restaurant.defaultLanguage} required /></Field>
          </div>
          <button className="primary-action" disabled={busy}>{he ? "הוספה" : "Add"}</button>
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
            }, he ? "הקטגוריה נוצרה" : "Category created");
          }}
        >
          <h3>{he ? "קטגוריה חדשה" : "New category"}</h3>
          <div className="form-grid">
            <Field label={he ? "תפריט" : "Menu"}>
              <select name="menuId" required defaultValue={selectedMenuId || undefined}>
                {menus.map((menu) => <option key={menu.id} value={menu.id}>{menu.name}</option>)}
              </select>
            </Field>
            <Field label={he ? "שם" : "Name"}><input name="name" required /></Field>
            <Field label={he ? "תחת קטגוריה" : "Under category"}>
              <select name="parentCategoryId" defaultValue="">
                <option value="">{he ? "קטגוריה ראשית" : "Top-level category"}</option>
                {categories
                  .filter((category) => category.menuId === (selectedMenuId || menus[0]?.id) && !category.parentCategoryId)
                  .map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </Field>
          </div>
          <button className="primary-action" disabled={busy || !menus.length}>{he ? "הוספה" : "Add"}</button>
        </form>
      ) : null}

      {createPanel === "dish" ? (
        <MenuItemForm
          restaurant={restaurant}
          locale={locale}
          categories={activeCategoriesForCreate}
          defaultCategoryId={selectedCategoryId !== "all" ? selectedCategoryId : undefined}
          busy={busy}
          he={he}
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
          he={he}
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
          <span>{he ? "חיפוש מנה" : "Search dishes"}</span>
          <input
            type="search"
            value={dishQuery}
            onChange={(event) => {
              setDishQuery(event.target.value);
              setExpandedItemId(null);
            }}
            placeholder={he ? "שם, כינוי, תיאור או קטגוריה…" : "Name, alias, description, or category…"}
          />
        </label>
        <label className="field">
          <span>{he ? "תפריט" : "Menu"}</span>
          <select
            value={selectedMenuId}
            disabled={!menus.length}
            onChange={(event) => {
              setSelectedMenuId(event.target.value);
              setSelectedCategoryId("all");
              setExpandedItemId(null);
            }}
          >
            {!menus.length ? <option value="">{he ? "אין תפריטים" : "No menus"}</option> : null}
            {menus
              .slice()
              .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name))
              .map((menu) => {
                const count = menuItemCounts.get(menu.id) ?? 0;
                const marks = [
                  menu.isDefault ? (he ? "ברירת מחדל" : "default") : null,
                  menu.active ? null : (he ? "כבוי" : "off"),
                  he ? `${count} מנות` : `${count} dishes`,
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
              he ? "סטטוס התפריט עודכן" : "Menu status updated",
            )}
          >
            {selectedMenu.active ? (he ? "כיבוי תפריט" : "Disable menu") : (he ? "הפעלת תפריט" : "Enable menu")}
          </button>
        ) : null}
        <p className="menu-result-count">
          {he ? `${visibleItems.length} מנות` : `${visibleItems.length} dishes`}
        </p>
      </div>

      {!menus.length ? (
        <div className="menu-empty-state">
          <strong>{he ? "אין תפריטים עדיין" : "No menus yet"}</strong>
          <p>{he ? "צרו תפריט חדש או טענו תפריט דמו כדי להתחיל." : "Create a new menu or load the demo menu to get started."}</p>
        </div>
      ) : (
        <div className="menu-browser-body">
          <aside className="menu-category-rail" aria-label={he ? "קטגוריות" : "Categories"}>
            <button
              type="button"
              className={`menu-category-chip${selectedCategoryId === "all" ? " is-active" : ""}`}
              onClick={() => selectCategory("all")}
            >
              <span>{he ? "הכל" : "All"}</span>
              <strong>{itemsInSelectedMenu.length}</strong>
            </button>
            {categoryRows.map(({ category, depth }) => (
              <div className={`menu-category-row${depth > 0 ? " is-child" : ""}${selectedCategoryId === category.id ? " is-active" : ""}`} key={category.id} style={depth > 0 ? { marginInlineStart: `${depth * 0.85}rem` } : undefined}>
                <button type="button" className="menu-category-chip" onClick={() => selectCategory(category.id)}>
                  <span>{category.name}{category.active ? "" : he ? " (כבוי)" : " (off)"}</span>
                  <strong>{dishCountFor(category.id)}</strong>
                </button>
                <button
                  type="button"
                  className="menu-category-toggle"
                  disabled={busy}
                  aria-label={he ? `העלאת ${category.name}` : `Move ${category.name} up`}
                  onClick={() => void run(
                    () => reorderMenuCategories(
                      getDb(),
                      restaurant.id,
                      selectedMenuId,
                      siblingCategoryOrder(menuCategories, selectedMenuId, category.id, -1),
                    ),
                    he ? "סדר הקטגוריות עודכן" : "Category order updated",
                  )}
                >
                  {he ? "למעלה" : "Up"}
                </button>
                <button
                  type="button"
                  className="menu-category-toggle"
                  disabled={busy}
                  aria-label={he ? `הורדת ${category.name}` : `Move ${category.name} down`}
                  onClick={() => void run(
                    () => reorderMenuCategories(
                      getDb(),
                      restaurant.id,
                      selectedMenuId,
                      siblingCategoryOrder(menuCategories, selectedMenuId, category.id, 1),
                    ),
                    he ? "סדר הקטגוריות עודכן" : "Category order updated",
                  )}
                >
                  {he ? "למטה" : "Down"}
                </button>
                <button
                  type="button"
                  className="menu-category-toggle"
                  disabled={busy}
                  onClick={() => void run(
                    () => setMenuCategoryActive(getDb(), category.id, !category.active),
                    he ? "סטטוס הקטגוריה עודכן" : "Category status updated",
                  )}
                >
                  {category.active ? (he ? "כיבוי" : "Off") : (he ? "הפעלה" : "On")}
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
                  }, he ? "שם הקטגוריה נשמר" : "Category name saved");
                }}
              >
                <Field label={he ? "שם קטגוריה בעברית" : "Hebrew category name"}>
                  <input name="categoryName" defaultValue={categoryById.get(selectedCategoryId)?.name ?? ""} required />
                </Field>
                <button type="submit" disabled={busy}>{he ? "שמירת קטגוריה" : "Save category"}</button>
              </form>
            ) : null}
            {!menuCategories.length ? (
              <p className="muted-copy">{he ? "אין קטגוריות בתפריט זה." : "No categories in this menu."}</p>
            ) : null}
          </aside>

          <div className="menu-dish-list" role="list">
            {!visibleItems.length ? (
              <div className="menu-empty-state">
                <strong>{he ? "לא נמצאו מנות" : "No dishes match"}</strong>
                <p>
                  {dishQuery.trim()
                    ? (he ? "נסו חיפוש אחר או בחרו קטגוריה אחרת." : "Try a different search or category.")
                    : (he ? "הוסיפו מנה או בחרו קטגוריה אחרת." : "Add a dish or pick another category.")}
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
                        {item.imageUrl ? "" : ` · ${he ? "אין תמונה" : "no image"}`}
                      </span>
                      <span className={`menu-availability-badge${itemStock.available ? " is-on" : ""}`}>
                        {stockLabel(itemStock.stockStatus, itemStock.stockLeft, he, ru)}
                      </span>
                    </button>
                    <StockStatusSelect
                      status={itemStock.stockStatus}
                      stockLeft={itemStock.stockLeft}
                      disabled={busy}
                      he={he}
                      ru={ru}
                      onSave={(stockStatus, stockLeft) => void run(
                        () => setMenuItemStock(getDb(), item.id, { stockStatus, stockLeft }),
                        he ? "המלאי הכללי עודכן" : ru ? "Общий запас обновлён" : "Global stock updated",
                      )}
                    />
                  </div>

                  {expanded ? (
                    <div className="menu-item-main">
                      {itemStock.hidden ? (
                        <p role="status">{he ? "המנה בארכיון. להחזרה לתפריט בחרו מצב מלאי מתאים." : "Archived. Choose a stock status to restore this dish."}</p>
                      ) : (
                        <button type="button" className="secondary-action" disabled={busy} onClick={() => {
                          if (!window.confirm(he ? "להעביר את המנה לארכיון בכל הסניפים? הזמנות קודמות יישמרו." : "Archive this dish across all branches? Previous orders will be retained.")) return;
                          void run(() => setMenuItemStock(getDb(), item.id, { stockStatus: "HIDDEN" }),
                            he ? "המנה הועברה לארכיון" : "Dish archived");
                        }}>{he ? "העברה לארכיון" : "Archive dish"}</button>
                      )}
                      <form className="menu-verification-row" key={JSON.stringify([item.id, item.isAlcohol])} onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(() => setMenuItemAlcohol(getDb(), item.id, data.has("isAlcohol")),
                          he ? "הגדרות ההזמנה נשמרו" : "Ordering settings saved");
                      }}>
                        <label><input type="checkbox" name="isAlcohol" defaultChecked={item.isAlcohol} />{he ? "מכיל אלכוהול" : "Contains alcohol"}</label>
                        <button type="submit" disabled={busy}>{he ? "שמירת הגדרות הזמנה" : "Save ordering settings"}</button>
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
                        }, he ? "המנה נשמרה" : "Dish saved");
                      }}>
                        <label className="field">
                          <span>{he ? "שם למטבח (עברית)" : "Kitchen name (Hebrew)"}</span>
                          <input name="hebrewName" defaultValue={item.name} required maxLength={160} />
                        </label>
                        <label className="field">
                          <span>{he ? "תיאור בעברית" : "Hebrew description"}</span>
                          <input name="hebrewDescription" defaultValue={item.description} maxLength={2000} />
                        </label>
                        <button type="submit" disabled={busy}>{he ? "שמירת מנה" : "Save dish"}</button>
                      </form>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(async () => setMenuItemImageUrl(getDb(), item.id, await imageValueFromForm(data, "imageUrl", item.imageUrl)), he ? "תמונת המנה נשמרה" : "Dish image saved");
                      }}>
                        <ImageUploadFields key={item.imageUrl} name="imageUrl" current={item.imageUrl} locale={locale} disabled={busy} />
                        <button type="submit" disabled={busy}>{he ? "שמירת תמונה" : "Save image"}</button>
                      </form>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(
                          async () => {
                            await setMenuItemLocalizedNames(getDb(), item.id, guestNamesFromForm(data, restaurant));
                            await cacheCatalogTranslations("dish", item.id);
                          },
                          he ? "שמות האורח נשמרו" : "Guest names saved",
                        );
                      }}>
                        <GuestNameFields restaurant={restaurant} he={he} values={item.localizedNames} />
                        <button type="submit" disabled={busy}>{he ? "שמירת שמות לאורח" : "Save guest names"}</button>
                      </form>
                      {stations.length > 0 ? (
                        <form className="menu-verification-row" onSubmit={(event) => {
                          event.preventDefault();
                          const stationId = String(new FormData(event.currentTarget).get("stationId") ?? "");
                          void run(async () => {
                            const callable = httpsCallable(getFirebaseFunctions(), "setMenuItemPreparationStation");
                            await callable({ menuItemId: item.id, stationId });
                          }, he ? "התחנה נשמרה" : "Station saved");
                        }}>
                          <label>{he ? "תחנת הכנה" : "Preparation station"}
                            <select name="stationId" required key={item.preparationStationId ?? "none"} defaultValue={item.preparationStationId ?? ""}>
                              <option value="">{he ? "בחירת תחנה" : "Choose a station"}</option>
                              {stations.map((station) => <option key={station.id} value={station.id} disabled={station.status !== "ACTIVE"}>{station.name}</option>)}
                            </select>
                          </label>
                          <button type="submit" disabled={busy}>{he ? "שמירת תחנה" : "Save station"}</button>
                        </form>
                      ) : null}
                      <p>{item.preparationTimeMin}–{item.preparationTimeMax} {he ? "דקות" : "min"}</p>
                      <p>{item.allergens.length
                        ? `${he ? "אלרגנים" : "Allergens"}: ${item.allergens.join(", ")}`
                        : he ? "לא הוזנו אלרגנים — אין להסיק שהמנה בטוחה" : "No allergens entered — do not infer safety"}</p>
                      <form className="menu-verification-row" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void run(() => setMenuItemKnowledgeVerification(getDb(), item.id, {
                          ingredientDataStatus: String(data.get("ingredientStatus")) as MenuItem["ingredientDataStatus"],
                          allergenDataStatus: String(data.get("allergenStatus")) as MenuItem["allergenDataStatus"],
                        }), he ? "סטטוס אימות הידע נשמר" : "Knowledge verification saved");
                      }}>
                        <label>{he ? "מרכיבים" : "Ingredients"}<select name="ingredientStatus" defaultValue={item.ingredientDataStatus}><option value="UNKNOWN">Unknown</option><option value="PARTIAL">Partial</option><option value="VERIFIED">Verified</option></select></label>
                        <label>{he ? "אלרגנים" : "Allergens"}<select name="allergenStatus" defaultValue={item.allergenDataStatus}><option value="UNKNOWN">Unknown</option><option value="PARTIAL">Partial</option><option value="VERIFIED">Verified</option></select></label>
                        <button type="submit" disabled={busy}>{he ? "אימות" : "Save verification"}</button>
                      </form>
                      <p>{modifiers.filter((group) => group.menuItemId === item.id).map((group) => group.name).join(" · ") || (he ? "אין תוספות" : "No modifiers")}</p>
                      <StockStatusSelect
                        status={itemStock.stockStatus}
                        stockLeft={itemStock.stockLeft}
                        disabled={busy}
                        he={he}
                        ru={ru}
                        onSave={(stockStatus, stockLeft) => void run(
                          () => setMenuItemStock(getDb(), item.id, { stockStatus, stockLeft }),
                          he ? "המלאי בכל הסניפים עודכן" : ru ? "Запас во всех филиалах обновлён" : "Stock updated for every branch",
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
                              he={he}
                              ru={ru}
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
  he,
  ru,
  onSave,
}: {
  status: MenuStockStatus;
  stockLeft: number | null;
  disabled: boolean;
  he: boolean;
  ru: boolean;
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
        aria-label={he ? "מצב מלאי" : ru ? "Статус запаса" : "Stock status"}
        value={next}
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => setNext(event.target.value as MenuStockStatus)}
      >
        {MENU_STOCK_STATUSES.map((value) => (
          <option key={value} value={value}>{stockLabel(value, value === "LIMITED" ? Number(left) || 1 : null, he, ru)}</option>
        ))}
      </select>
      {next === "LIMITED" ? (
        <input
          aria-label={he ? "כמות שנותרה" : ru ? "Остаток" : "Remaining count"}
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
        {he ? "עדכון מלאי" : ru ? "Обновить запас" : "Update stock"}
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
  he,
  ru,
  run,
}: {
  restaurantId: string;
  branch: BranchProfile;
  item: MenuItem;
  current?: MenuItemBranchSetting;
  stock: { stockStatus: MenuStockStatus; stockLeft: number | null };
  busy: boolean;
  he: boolean;
  ru: boolean;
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
        }), he ? `הגדרות ${branch.name} נשמרו` : ru ? `Настройки ${branch.name} сохранены` : `${branch.name} settings saved`);
      }}
    >
      <strong>{branch.name}</strong>
      <label>
        <span>{he ? "מלאי" : ru ? "Запас" : "Stock"}</span>
        <select name="stockStatus" defaultValue={stock.stockStatus}>
          {MENU_STOCK_STATUSES.map((value) => (
            <option key={value} value={value}>{stockLabel(value, value === "LIMITED" ? stock.stockLeft : null, he, ru)}</option>
          ))}
        </select>
      </label>
      <label>
        <span>{he ? "נותרו" : ru ? "Осталось" : "Left"}</span>
        <input name="stockLeft" type="number" min="1" defaultValue={stock.stockLeft ?? 1} />
      </label>
      <label><span>{he ? "מינ׳" : "Min"}</span><input name="prepMin" type="number" min="0" defaultValue={current?.preparationTimeMin ?? item.preparationTimeMin} /></label>
      <label><span>{he ? "מקס׳" : "Max"}</span><input name="prepMax" type="number" min="0" defaultValue={current?.preparationTimeMax ?? item.preparationTimeMax} /></label>
      <label><span>{he ? "עיכוב" : "Delay"}</span><input name="delay" type="number" min="0" defaultValue={current?.additionalDelayMinutes ?? 0} /></label>
      <button disabled={busy}>{he ? "שמירה" : ru ? "Сохранить" : "Save"}</button>
    </form>
  );
}

function ProfileEditor({ restaurant, busy, he, run, message, error }: {
  restaurant: RestaurantProfile;
  busy: boolean;
  he: boolean;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
  message: string | null;
  error: string | null;
}) {
  return (
    <section className="operations-section">
      <Notice message={message} error={error} />
      <h2>{he ? "פרופיל המסעדה" : "Restaurant profile"}</h2>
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
          }), he ? "פרופיל המסעדה נשמר" : "Restaurant profile saved");
        }}
      >
        <Field label={he ? "שם המסעדה" : "Restaurant name"}><input name="name" defaultValue={restaurant.name} required /></Field>
        <Field label={he ? "קונספט ותיאור" : "Concept and description"}><textarea name="concept" defaultValue={restaurant.conceptDescription} rows={4} /></Field>
        <Field label={he ? "סוגי מטבח (מופרדים בפסיק)" : "Cuisine types (comma separated)"}><input name="cuisines" defaultValue={restaurant.cuisineTypes.join(", ")} /></Field>
        <Field label={he ? "סגנון שירות" : "Service style"}><select name="serviceStyle" defaultValue={restaurant.serviceStyle}><option value="CASUAL_DINING">Casual dining</option><option value="FINE_DINING">Fine dining</option><option value="FAST_CASUAL">Fast casual</option><option value="CAFE">Cafe</option></select></Field>
        <Field label={he ? "רמת מחיר (1–4)" : "Price level (1–4)"}><input name="priceLevel" type="number" min="1" max="4" defaultValue={restaurant.priceLevel} /></Field>
        <Field label={he ? "קהל יעד" : "Target audience"}><input name="audience" defaultValue={restaurant.targetAudience} /></Field>
        <Field label={he ? "אווירה ותגיות" : "Atmosphere tags"}><input name="atmosphere" defaultValue={restaurant.atmosphereTags.join(", ")} /></Field>
        <Field label="Email"><input name="email" type="email" defaultValue={restaurant.contactEmail} /></Field>
        <Field label={he ? "טלפון" : "Phone"}><input name="phone" defaultValue={restaurant.phone} /></Field>
        <Field label="Website"><input name="website" defaultValue={restaurant.website} /></Field>
        <Field label={he ? "אזור זמן" : "Timezone"}><input name="timezone" defaultValue={restaurant.timezone} /></Field>
        <Field label={he ? "שפת ברירת מחדל (כללית)" : "Default language (general)"}><input name="language" defaultValue={restaurant.defaultLanguage} /></Field>
        <Field label={he ? "שפות נתמכות" : "Supported languages"}><input name="languages" defaultValue={restaurant.supportedLanguages.join(", ")} /></Field>
        <Field label={he ? "שפת פתיחת שיחה קולית" : "Voice conversation start language"}>
          <select name="voiceStartLanguage" defaultValue={restaurant.voiceStartLanguage || restaurant.defaultLanguage}>
            {voiceStartLanguageOptions(restaurant).map((option) => (
              <option key={option.code} value={option.code}>{he ? option.labelHe : option.labelEn}</option>
            ))}
          </select>
        </Field>
        <p className="field-help">{he
          ? "זו השפה שבה GAIA תפתח את השיחה הקולית (ברכה ראשונה), עד שהאורח יבקש במפורש לעבור לשפה אחרת. חייבת להיות אחת מהשפות הנתמכות."
          : "GAIA opens Live Voice in this language (first greeting) until the guest explicitly asks to switch. Must be one of the supported languages."}</p>
        <Field label={he ? "מטבע" : "Currency"}><input name="currency" defaultValue={restaurant.currency} /></Field>
        <Field label={he ? "מצב הפעלה" : "Operating mode"}><select name="mode" defaultValue={restaurant.operatingMode}><option value="SIMULATION">Simulation</option><option value="PILOT">Pilot</option><option value="PRODUCTION">Production</option></select></Field>
        <label className="checkbox-field"><input name="active" type="checkbox" defaultChecked={restaurant.active} />{he ? "המסעדה פעילה" : "Restaurant active"}</label>
        <label className="checkbox-field"><input name="orderingEnabled" type="checkbox" defaultChecked={restaurant.orderingEnabled} />{he ? "הזמנות פעילות" : "Ordering enabled"}</label>
        <label className="checkbox-field"><input name="voiceEnabled" type="checkbox" defaultChecked={restaurant.voiceEnabled} />{he ? "שיחה קולית פעילה" : "Voice enabled"}</label>
        <label className="checkbox-field"><input name="storeTranscripts" type="checkbox" defaultChecked={restaurant.storeTranscripts} />{he ? "שמירת תמלילי צ'אט וקול" : "Store guest chat and voice transcripts"}</label>
        <p className="field-help">{he
          ? "כשהאפשרות כבויה, השיחה והקול מעובדים כדי לתת שירות, אבל התמליל לא נשמר אחרי הטיפול. אודיו גולמי אינו נשמר."
          : "When disabled, chat and voice are processed to provide service, but transcripts are not kept after that turn. Raw microphone audio is not stored."}</p>
        <Field label={he ? "שמירת תמלילי צ'אט וקול (ימים)" : "Keep guest chat and voice transcripts for (days)"}>
          <input name="retention" type="number" min="1" max="365" defaultValue={restaurant.transcriptRetentionDays} />
        </Field>
        <button className="primary-action" disabled={busy}>{he ? "שמירה" : "Save"}</button>
      </form>
    </section>
  );
}

function MenuItemForm({ restaurant, categories, defaultCategoryId, busy, he, locale, run, cacheTranslations }: {
  restaurant: RestaurantProfile;
  categories: MenuCategory[];
  defaultCategoryId?: string;
  busy: boolean;
  he: boolean;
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
        void run(async () => createMenuItem(getDb(), {
          restaurantId: restaurant.id,
          menuId: category.menuId,
          categoryId: category.id,
          name: String(data.get("name")),
          aliases: csv(data.get("aliases")),
          localizedNames: guestNamesFromForm(data, restaurant),
          description: String(data.get("description")),
          price: Number(data.get("price")),
          currency: restaurant.currency,
          imageUrl: await imageValueFromForm(data, "imageUrl"),
          ingredients: csv(data.get("ingredients")),
          ingredientDataStatus: String(data.get("ingredientDataStatus") ?? "UNKNOWN") as MenuItem["ingredientDataStatus"],
          allergens: csv(data.get("allergens")),
          mayContain: csv(data.get("mayContain")),
          allergenDataStatus: String(data.get("allergenDataStatus") ?? "UNKNOWN") as MenuItem["allergenDataStatus"],
          dietaryTags: csv(data.get("dietary")),
          flavorTags: csv(data.get("flavors")),
          recommendationTags: csv(data.get("recommendations")),
          pairingItemIds: [],
          spiceLevel: String(data.get("spice")) as MenuItem["spiceLevel"],
          portionDescription: String(data.get("portion")),
          isAlcohol: data.has("isAlcohol"),
          servesPeople: Number(data.get("serves")),
          preparationTimeMin: Number(data.get("prepMin")),
          preparationTimeMax: Number(data.get("prepMax")),
          kitchenStation: String(data.get("station")),
          courseType: String(data.get("course")),
          quickPreparation: data.get("quick") === "on",
          available: true,
        }).then((itemId) => cacheTranslations("dish", itemId)), he ? "המנה נוצרה" : "Dish created");
      }}
    >
      <h3>{he ? "מנה חדשה" : "New dish"}</h3>
      <div className="form-grid">
        <Field label={he ? "קטגוריה" : "Category"}>
          <select name="categoryId" required defaultValue={preferredCategoryId}>
            {categories.map((category) => {
              const parentName = category.parentCategoryId
                ? categories.find((row) => row.id === category.parentCategoryId)?.name
                : "";
              return <option key={category.id} value={category.id}>{parentName ? `${parentName} / ${category.name}` : category.name}</option>;
            })}
          </select>
        </Field>
        <Field label={he ? "שם למטבח (עברית)" : "Kitchen name (Hebrew)"}><input name="name" required /></Field>
        <GuestNameFields restaurant={restaurant} he={he} />
        <Field label={he ? "תיאור" : "Description"}><input name="description" /></Field>
        <Field label={he ? "מחיר" : "Price"}><input name="price" type="number" min="0" step="0.01" required /></Field>
        <ImageUploadFields name="imageUrl" locale={locale} disabled={busy} />
        <Field label={he ? "שמות חלופיים" : "Aliases"}><input name="aliases" /></Field>
        <Field label={he ? "מרכיבים" : "Ingredients"}><input name="ingredients" /></Field>
        <Field label={he ? "אלרגנים" : "Allergens"}><input name="allergens" /></Field>
        <Field label={he ? "עלול להכיל" : "May contain"}><input name="mayContain" /></Field>
        <Field label={he ? "אימות נתוני מרכיבים" : "Ingredient data verification"}><select name="ingredientDataStatus" defaultValue="UNKNOWN"><option value="UNKNOWN">Unknown</option><option value="PARTIAL">Partial</option><option value="VERIFIED">Verified</option></select></Field>
        <Field label={he ? "אימות נתוני אלרגנים" : "Allergen data verification"}><select name="allergenDataStatus" defaultValue="UNKNOWN"><option value="UNKNOWN">Unknown</option><option value="PARTIAL">Partial</option><option value="VERIFIED">Verified</option></select></Field>
        <Field label={he ? "תגיות תזונה" : "Dietary tags"}><input name="dietary" placeholder="vegan, gluten-free" /></Field>
        <Field label={he ? "טעמים" : "Flavor tags"}><input name="flavors" /></Field>
        <Field label={he ? "מתאים להמלצה" : "Recommendation tags"}><input name="recommendations" placeholder="kids, sharing, popular" /></Field>
        <Field label={he ? "חריפות" : "Spice"}><select name="spice"><option value="NONE">None</option><option value="MILD">Mild</option><option value="MEDIUM">Medium</option><option value="HOT">Hot</option><option value="VERY_HOT">Very hot</option></select></Field>
        <Field label={he ? "תיאור מנה/גודל" : "Portion"}><input name="portion" /></Field>
        <label><input type="checkbox" name="isAlcohol" />{he ? "מכיל אלכוהול" : "Contains alcohol"}</label>
        <Field label={he ? "מספר סועדים" : "Serves"}><input name="serves" type="number" min="1" defaultValue="1" /></Field>
        <Field label={he ? "זמן הכנה מינימלי" : "Prep min"}><input name="prepMin" type="number" min="0" defaultValue="10" /></Field>
        <Field label={he ? "זמן הכנה מקסימלי" : "Prep max"}><input name="prepMax" type="number" min="0" defaultValue="15" /></Field>
        <Field label={he ? "תחנת מטבח" : "Kitchen station"}><input name="station" /></Field>
        <Field label={he ? "סוג מנה" : "Course"}><input name="course" placeholder="starter, main, dessert" /></Field>
      </div>
      <label className="checkbox-field"><input name="quick" type="checkbox" />{he ? "הכנה מהירה" : "Quick preparation"}</label>
      <button className="primary-action" disabled={busy || !categories.length}>{he ? "הוספת מנה" : "Add dish"}</button>
    </form>
  );
}

function ModifierForm({ restaurantId, items, busy, he, run, cacheTranslations }: {
  restaurantId: string;
  items: MenuItem[];
  busy: boolean;
  he: boolean;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
  cacheTranslations: (kind: "category" | "dish" | "option", id: string) => Promise<void>;
}) {
  const [optionRows, setOptionRows] = useState([0]);
  const nextRow = useRef(1);
  return (
    <form
      className="operations-form wide"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const options = optionRows.map(row => ({
          id: crypto.randomUUID(),
          name: String(data.get("option-" + row)).trim(),
          priceDelta: Number(data.get("price-" + row)),
          available: true,
        }));
        void run(() => createModifierGroup(getDb(), {
          restaurantId,
          menuItemId: String(data.get("itemId")),
          name: String(data.get("name")),
          required: data.get("required") === "on",
          minSelections: Number(data.get("min")),
          maxSelections: Number(data.get("max")),
          options,
        }).then((groupId) => cacheTranslations("option", groupId)), he ? "קבוצת השינויים נוצרה" : "Modifier group created");
      }}
    >
      <h3>{he ? "תוספות ושינויים" : "Modifiers"}</h3>
      <div className="form-grid">
        <Field label={he ? "מנה" : "Dish"}><select name="itemId" required>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label={he ? "שם הקבוצה" : "Group name"}><input name="name" placeholder={he ? "בחירת תוספת" : "Choose a side"} required /></Field>
        {optionRows.map((row, index) => <fieldset key={row}>
          <legend>{he ? "אפשרות" : "Option"} {index + 1}</legend>
          <Field label={he ? "שם התוספת" : "Option name"}><input name={"option-" + row} required pattern=".*\S.*" /></Field>
          <Field label={he ? "תוספת מחיר" : "Extra price"}><input name={"price-" + row} type="number" min="0" step="0.01" defaultValue="0" required /></Field>
          {optionRows.length > 1 && <button type="button" onClick={() => setOptionRows(rows => rows.filter(id => id !== row))}>{he ? "הסרה" : "Remove"}</button>}
        </fieldset>)}
        <button type="button" onClick={() => {
          const id = nextRow.current++;
          setOptionRows(rows => [...rows, id]);
        }}>{he ? "הוספת אפשרות" : "Add option"}</button>
        <Field label={he ? "מינימום בחירות" : "Minimum"}><input name="min" type="number" min="0" defaultValue="0" /></Field>
        <Field label={he ? "מקסימום בחירות" : "Maximum"}><input name="max" type="number" min="1" defaultValue="1" /></Field>
      </div>
      <label className="checkbox-field"><input name="required" type="checkbox" />{he ? "בחירה חובה" : "Required"}</label>
      <button className="primary-action" disabled={busy || !items.length}>{he ? "הוספת קבוצה" : "Add group"}</button>
    </form>
  );
}
