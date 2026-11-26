/**
 * Vivino wine & alcohol menu — https://www.vivino.co.il/menu/wine
 * Each subsection is its own category. prices: number | [glass, bottle] | [a, b, c]
 */

function slug(value) {
  return String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\u0590-\u05ff]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "item";
}

function sizeOptions(prices, labels) {
  const base = prices[0];
  return prices.map((price, index) => ({
    id: `opt-${index}`,
    name: `${labels[index]} (${price} ₪)`,
    priceDelta: price - base,
    available: true,
    externalMappings: { tabitOptionId: null },
  }));
}

function drinkItem({
  categoryKey,
  name,
  aliases = [],
  description = "",
  prices,
  sizeLabels,
  allergens = [],
  dietaryTags = ["vegetarian"],
  flavorTags = [],
  courseType = "drink",
}) {
  const priceList = Array.isArray(prices) ? prices : [prices];
  const basePrice = priceList[0];
  const id = `demo-${categoryKey}-${slug(name)}`;
  /** @type {Record<string, unknown>} */
  const item = {
    id,
    categoryKey,
    name,
    aliases: [...new Set([name, ...aliases].filter(Boolean))],
    description,
    price: basePrice,
    ingredients: [],
    allergens,
    dietaryTags,
    flavorTags,
    recommendationTags: [],
    courseType,
    portionDescription: courseType === "wine" ? "יין" : courseType === "cocktail" ? "קוקטייל" : courseType === "beer" ? "בירה" : "אלכוהול",
    preparationTimeMin: 1,
    preparationTimeMax: 5,
    kitchenStation: "bar",
    quickPreparation: true,
  };
  if (priceList.length > 1) {
    const labels = sizeLabels ?? (
      priceList.length === 2 ? ["כוס", "בקבוק"]
        : priceList.length === 3 ? ["כוס", "חצי", "בקבוק"]
          : priceList.map((_, i) => `אופציה ${i + 1}`)
    );
    item.modifierGroupId = `${id}-size`;
    item.modifierGroup = {
      name: "בחירת הגשה",
      required: true,
      minSelections: 1,
      maxSelections: 1,
      options: sizeOptions(priceList, labels),
    };
  }
  return item;
}

/** @type {Array<{ id: string, name: string, sortOrder: number }>} */
export const ALCOHOL_CATEGORIES = [
  { id: "demo-sparkling", name: "מבעבעים", sortOrder: 10 },
  { id: "demo-white-wine", name: "יינות לבנים", sortOrder: 11 },
  { id: "demo-white-wine-il", name: "יינות לבנים ישראליים", sortOrder: 12 },
  { id: "demo-rose-wine", name: "רוזה", sortOrder: 13 },
  { id: "demo-red-wine", name: "יינות אדומים", sortOrder: 14 },
  { id: "demo-red-wine-il", name: "יינות אדומים ישראליים", sortOrder: 15 },
  { id: "demo-aperitif", name: "אפריטיף", sortOrder: 16 },
  { id: "demo-vodka", name: "וודקה", sortOrder: 17 },
  { id: "demo-gin", name: "ג'ין", sortOrder: 18 },
  { id: "demo-rum", name: "רום", sortOrder: 19 },
  { id: "demo-tequila", name: "טקילה", sortOrder: 20 },
  { id: "demo-anise", name: "אניס", sortOrder: 21 },
  { id: "demo-cognac", name: "קוניאק", sortOrder: 22 },
  { id: "demo-liqueur", name: "ליקרים", sortOrder: 23 },
  { id: "demo-whisky", name: "וויסקי", sortOrder: 24 },
  { id: "demo-beer-bottle", name: "בירות בקבוק", sortOrder: 25 },
  { id: "demo-beer-draft", name: "בירות חבית", sortOrder: 26 },
  { id: "demo-cocktails", name: "קוקטיילים", sortOrder: 27 },
];

const CATEGORY_KEY_BY_ID = Object.fromEntries(
  ALCOHOL_CATEGORIES.map((category) => [category.id, category.id.replace(/^demo-/, "")]),
);

function itemsFor(categoryId, rows, defaultCourseType = "drink") {
  const categoryKey = CATEGORY_KEY_BY_ID[categoryId];
  return rows.map((row) => {
    const { courseType = defaultCourseType, ...rest } = row;
    const item = drinkItem({ categoryKey, courseType, ...rest });
    const { categoryKey: _key, ...publicItem } = item;
    return { ...publicItem, categoryId };
  });
}

export function buildAlcoholMenuItems() {
  return [
    ...itemsFor("demo-sparkling", [
      {
        name: "למברוסקו רוזה, קאוויקיולי",
        aliases: ["lambrusco", "למברוסקו", "למברוסקו רוזה"],
        description: "למברוסקו רוזה, מתקתק ונעים, אמיליה רומניה, איטליה",
        prices: [39, 132],
        courseType: "wine",
        flavorTags: ["sweet", "sparkling"],
      },
      {
        name: "פרוסקו אקסטרא דריי, מאסקיו דיי קאבליירי",
        aliases: ["prosecco", "פרוסקו"],
        description: "מבעבע יבש מאיזור ונטו, פירותי וקל",
        prices: [39, 132],
        courseType: "wine",
        flavorTags: ["dry", "sparkling"],
      },
      {
        name: "שמפניה בלאן דה נואר",
        aliases: ["champagne", "שמפניה", "blanc de noirs"],
        description: "שמפניה עשירה ומורכבת על בסיס פינו נואר",
        prices: 320,
        courseType: "wine",
        flavorTags: ["sparkling"],
      },
    ], "wine"),

    ...itemsFor("demo-white-wine", [
      {
        name: "VIVINO BIANCO יין הבית",
        aliases: ["vivino bianco", "יין בית לבן", "שרדונה בית"],
        description: "שרדונה מכרמי סן מרזאנו-סאלנטו, פרחוני עם מתיקות מרומזת",
        prices: [46, 148],
        flavorTags: ["floral"],
      },
      {
        name: "שרדונה קורטה ג'יארה, אלגריני",
        aliases: ["chardonnay", "שרדונה", "corte giara"],
        description: "ניחוחות תפוחים ואגסים עם רמז להדרים, ונטו",
        prices: [52, 184],
      },
      {
        name: "גוורצטראמינר, שאטו סיינט מישל",
        aliases: ["gewurztraminer", "גוורצטראמינר"],
        description: "ארומות מתובלות של הדרים וצוף, ארה״ב",
        prices: [52, 184],
        flavorTags: ["aromatic"],
      },
      {
        name: "סאנסר, לאון וטאן",
        aliases: ["sancerre", "סאנסר", "sauvignon blanc"],
        description: "סוביניון בלאן מסאנסר, רענן ומינרלי",
        prices: [59, 218],
        flavorTags: ["fresh", "mineral"],
      },
      {
        name: "שאבלי, גסטון אנדרה",
        aliases: ["chablis", "שאבלי"],
        description: "גוף בינוני עם עושר מינרלי, צרפת",
        prices: [59, 218],
        flavorTags: ["mineral"],
      },
      {
        name: "סובניון בלאן, שיפ דרימס",
        aliases: ["sauvignon blanc", "סוביניון בלאן", "sheep dreams"],
        description: "יבש ורענן מניו זילנד, פרי לבן והדרים",
        prices: [54, 198],
        flavorTags: ["fresh"],
      },
      {
        name: "פינו גריג'יו, IS THIS IT",
        aliases: ["pinot grigio", "פינו גריג'יו"],
        description: "קליל ופירותי מהונגריה",
        prices: [44, 144],
        flavorTags: ["light"],
      },
      {
        name: "פראסקטי סופריורה, פונטנה קנדידה",
        aliases: ["frascati", "פראסקטי"],
        description: "היין הלבן של רומא, 750/375 מ״ל",
        prices: [89, 163],
        sizeLabels: ["375 מ״ל", "750 מ״ל"],
      },
    ], "wine"),

    ...itemsFor("demo-white-wine-il", [
      {
        name: "מארה ווייט, מאיה",
        aliases: ["mare white", "מארה ווייט", "מאיה לבן"],
        description: "פירות לבנים, עשבוניות קלה ומינרליות",
        prices: [52, 184],
      },
      {
        name: "גוורצטרמינר ספיישל ריזרב, ברקן",
        aliases: ["barkan gewurztraminer", "ברקן גוורצ"],
        description: "חצי יבש עם ארומה מתקתקה ופרחונית",
        prices: 184,
        flavorTags: ["semi-sweet"],
      },
      {
        name: "סוביניון בלאן 915, תל שיפון",
        aliases: ["tel shifon", "תל שיפון סוביניון"],
        description: "התיישן 9 חודשים על משקעיו, ארומות עשב לימון",
        prices: 219,
      },
      {
        name: "נטע לבן",
        aliases: ["neta white", "נטע לבן"],
        description: "קל ואלגנטי, שרדונה וסוביניון בלאן",
        prices: 172,
      },
    ], "wine"),

    ...itemsFor("demo-rose-wine", [
      {
        name: "רוזה, פלדשטיין",
        aliases: ["feldstein rose", "רוזה פלדשטיין"],
        description: "רוזה בסגנון פרובאנס, פירותי ומרענן",
        prices: 205,
      },
      {
        name: "רוזה ז'רדאן דה רוז', פול מאס",
        aliases: ["jardin de roses", "פול מאס רוזה"],
        description: "רוזה מדרום צרפת, תות ופרחי אביב",
        prices: 198,
      },
      {
        name: "רוזה טראמארי, סן מארזאנו",
        aliases: ["tramari", "רוזה טראמארי"],
        description: "רוזה איטלקי פירותי עם תיבול קליל",
        prices: [52, 184],
      },
      {
        name: "רוזה ALTA",
        aliases: ["alta rose", "רוזה אלטה"],
        description: "קברנה סוביניון מהגליל, תות שדה ופטל",
        prices: [44, 144],
      },
      {
        name: "וויט פרנק, טוליפ 375 מ״ל",
        aliases: ["white franc", "וויט פרנק", "טוליפ רוזה"],
        description: "קברנה פרנק וסוביניון בלאן, בקבוק 375 מ״ל",
        prices: 96,
      },
    ], "wine"),

    ...itemsFor("demo-red-wine", [
      {
        name: "VIVINO ROSSO יין הבית",
        aliases: ["vivino rosso", "יין בית אדום", "פרימיטיבו בית"],
        description: "פרימיטיבו מסן מרזאנו, דובדבן ושזיף",
        prices: [46, 148],
      },
      {
        name: "קיאנטי לאונרדו, טוסקנה",
        aliases: ["chianti", "קיאנטי"],
        description: "דובדבן ופירות אדומים, טוסקנה",
        prices: [52, 96, 184],
        sizeLabels: ["כוס", "חצי", "בקבוק"],
      },
      {
        name: "בורדו סופריור קרוז",
        aliases: ["bordeaux", "בורדו"],
        description: "מרלו, קברנה סוביניון וקברנה פרנק",
        prices: [54, 198],
      },
      {
        name: "נגרואמארו F סאן מרזאנו",
        aliases: ["negroamaro", "נגרואמארו"],
        description: "יין מלא מסמיך מפוליה",
        prices: 232,
      },
      {
        name: "וילה אנטינורי אדום",
        aliases: ["villa antinori", "אנטינורי"],
        description: "טוסקנה קלאסית, אלגנטי ועשיר",
        prices: [54, 105, 198],
        sizeLabels: ["כוס", "חצי", "בקבוק"],
      },
      {
        name: "איל ברושאטו אנטינורי",
        aliases: ["il bruciato", "ברושאטו"],
        description: "קברנה סוביניון, מרלו וסירה",
        prices: 205,
      },
    ], "wine"),

    ...itemsFor("demo-red-wine-il", [
      {
        name: "פטיט סירה טוליפ",
        aliases: ["petit syrah", "פטיט סירה", "טוליפ אדום"],
        description: "טרי ובוהק עם תבלינים מתוקים",
        prices: [52, 184],
      },
      {
        name: "קברנה סוביניון, טוליפ",
        aliases: ["tulip cabernet", "קברנה טוליפ"],
        description: "גוף מלא, פרי שחור וקקאו",
        prices: [52, 184],
      },
      {
        name: "מארה רד, מאיה",
        aliases: ["mare red", "מארה רד"],
        description: "ים-תיכוני מאוזן, מתאים גם לקיץ",
        prices: [52, 184],
      },
      {
        name: "סירה, להט אדום",
        aliases: ["syrah lahat", "סירה להט"],
        description: "15 חודשים בחביות אלון, עשיר ומורכב",
        prices: 232,
      },
      {
        name: "קברנה סוביניון 915, תל שיפון",
        aliases: ["tel shifon cabernet", "קברנה 915"],
        description: "18 חודשים באלון צרפתי, פירות יער",
        prices: 232,
      },
    ], "wine"),

    ...itemsFor("demo-aperitif", [
      { name: "מרטיני ביאנקו", aliases: ["martini bianco"], prices: 31 },
      { name: "מרטיני רוסו", aliases: ["martini rosso"], prices: 31 },
      { name: "מרטיני אקסטרא דריי", aliases: ["martini extra dry"], prices: 31 },
      { name: "מרטיני ביטר", aliases: ["martini bitter"], prices: 31 },
      { name: "קמפרי", aliases: ["campari"], prices: 35 },
      { name: "אפרול", aliases: ["aperol"], prices: 35 },
      { name: "גליאנו אפרטיבו", aliases: ["galliano"], prices: 31 },
    ]),

    ...itemsFor("demo-vodka", [
      { name: "אבסולוט", aliases: ["absolut", "וודקה אבסולוט"], prices: 39 },
      { name: "סטולי", aliases: ["stolichnaya", "סטוליצ׳ניה"], prices: 42 },
      { name: "גריי גוס", aliases: ["grey goose"], prices: 55 },
      { name: "בלוגה", aliases: ["beluga"], prices: 57 },
    ]),

    ...itemsFor("demo-gin", [
      { name: "ביפאיטר", aliases: ["beefeater"], prices: 39 },
      { name: "רוקו", aliases: ["roku"], prices: 48 },
      { name: "בומביי", aliases: ["bombay", "בומביי ספייר"], prices: 45 },
    ]),

    ...itemsFor("demo-rum", [
      { name: "בקרדי לבן", aliases: ["bacardi", "בקרדי"], prices: 39 },
      { name: "הוואנה קלאב", aliases: ["havana club"], prices: 39 },
      { name: "נגריטה", aliases: ["negrita"], prices: 34 },
    ]),

    ...itemsFor("demo-tequila", [
      { name: "רוסטר רוחו בלאנקו", aliases: ["rooster rojo", "טקילה בלאנקו"], prices: 42 },
      { name: "פטרון אנייחו", aliases: ["patron", "פטרון"], prices: 85 },
    ]),

    ...itemsFor("demo-anise", [
      { name: "ערק אשקלון", aliases: ["arak", "ערק"], prices: 35 },
      { name: "אוזו", aliases: ["ouzo"], prices: 37 },
      { name: "סמבוקה", aliases: ["sambuca"], prices: 37 },
    ]),

    ...itemsFor("demo-cognac", [
      { name: "קורווזיה VS", aliases: ["courvoisier vs"], prices: 55 },
      { name: "קורווזיה VSOP", aliases: ["courvoisier vsop"], prices: 75 },
      { name: "קורווזיה XO", aliases: ["courvoisier xo"], prices: 135 },
      { name: "רמי מרטן VSOP", aliases: ["remy martin vsop"], prices: 70 },
      { name: "רמי מרטן XO", aliases: ["remy martin xo"], prices: 152 },
      { name: "הנסי VSOP", aliases: ["hennessy vsop", "הנסי"], prices: 72 },
    ]),

    ...itemsFor("demo-liqueur", [
      { name: "גראפה נונינו ונדמיה", aliases: ["grappa", "גראפה"], prices: 45 },
      { name: "ייגרמייסטר", aliases: ["jagermeister", "ייגר"], prices: 42 },
      { name: "קוואנטרו", aliases: ["cointreau"], prices: 39 },
      { name: "קלואה", aliases: ["kahlua"], prices: 42 },
      { name: "מליבו", aliases: ["malibu"], prices: 42 },
      { name: "לימונצ'לו - וילה מסה", aliases: ["limoncello", "לימונצ'לו"], prices: 32 },
      { name: "סאוטרן קופורט", aliases: ["southern comfort"], prices: 45 },
    ]),

    ...itemsFor("demo-whisky", [
      { name: "ג'ק דניאלס", aliases: ["jack daniels", "ג'ק"], prices: 48, allergens: ["gluten"] },
      { name: "ג'יימסון", aliases: ["jameson"], prices: 46, allergens: ["gluten"] },
      { name: "מקאלן 12 פיין אוק", aliases: ["macallan 12"], prices: 85 },
      { name: "לפרוויג 10", aliases: ["laphroaig 10"], prices: 72 },
      { name: "גלנליווט 15", aliases: ["glenlivet 15"], prices: 85 },
      { name: "גלנליווט 12", aliases: ["glenlivet 12"], prices: 67 },
      { name: "אוכנטושן טרי ווד", aliases: ["auchentoshan"], prices: 75 },
      { name: "ג'וני ווקר שחור", aliases: ["johnnie walker black", "ג'וני ווקר"], prices: 53, allergens: ["gluten"] },
      { name: "שיבאס 12", aliases: ["chivas 12", "שיבאס"], prices: 42, allergens: ["gluten"] },
      { name: "אברלור 12", aliases: ["aberlour 12"], prices: 54 },
      { name: "פיימוס גראוס", aliases: ["famous grouse"], prices: 46, allergens: ["gluten"] },
      { name: "תוספת טוניק תומס הנרי", aliases: ["thomas henry tonic", "טוניק"], prices: 5, dietaryTags: ["vegan", "vegetarian", "gluten-free"] },
    ]),

    ...itemsFor("demo-beer-bottle", [
      { name: "פאולנר", aliases: ["paulaner"], prices: 32, allergens: ["gluten"], dietaryTags: ["vegetarian"] },
      { name: "הייניקן", aliases: ["heineken"], prices: 30, allergens: ["gluten"] },
      { name: "מורטי - איטלקית אותנטית", aliases: ["moretti", "מורטי"], prices: 31, allergens: ["gluten"] },
      { name: "גולדסטאר", aliases: ["goldstar", "גולדסטאר"], prices: 30, allergens: ["gluten"] },
      { name: "גולדסטאר UF", aliases: ["goldstar uf"], prices: 30, allergens: ["gluten"] },
      { name: "מלכה אדמונית", aliases: ["malka", "מלכה"], prices: 31, allergens: ["gluten"] },
    ], "beer"),

    ...itemsFor("demo-beer-draft", [
      {
        name: "גולדסטאר חבית",
        aliases: ["goldstar draft", "גולדסטאר שליש", "גולדסטאר חצי"],
        prices: [31, 36],
        sizeLabels: ["שליש", "חצי"],
        allergens: ["gluten"],
      },
      {
        name: "הייניקן חבית",
        aliases: ["heineken draft", "הייניקן שליש", "הייניקן חצי"],
        prices: [31, 36],
        sizeLabels: ["שליש", "חצי"],
        allergens: ["gluten"],
      },
      {
        name: "מורטי חבית",
        aliases: ["moretti draft", "מורטי חבית"],
        description: "מורטי איטלקית אותנטית מהחבית",
        prices: [29, 37],
        sizeLabels: ["250 מ״ל", "500 מ״ל"],
        allergens: ["gluten"],
      },
    ], "beer"),

    ...itemsFor("demo-cocktails", [
      {
        name: "הסנגריה של ויוינו",
        aliases: ["sangria", "סנגריה"],
        description: "משתנה בהתאם לעונה — יש לוודא עם הצוות",
        prices: [44, 92],
        sizeLabels: ["כוס", "קנקן"],
        courseType: "cocktail",
      },
      {
        name: "Monica Bellucci",
        aliases: ["מוניקה בלוצ'י", "קוקטייל הבית"],
        description: "וודקה סטולי, גליאנו, ליצ'י, סירופ אבטיח, חמוציות ולימון",
        prices: 54,
        courseType: "cocktail",
      },
      {
        name: "Gin & berries",
        aliases: ["gin and berries", "ג'ין ופירות יער"],
        description: "ג׳ין וויטלי ניל, קוואנטרו, סירופ פטל, פירות יער וגזוז אשכולית",
        prices: 54,
        courseType: "cocktail",
      },
      {
        name: "Green Punch",
        aliases: ["גרין פאנץ'"],
        description: "ג׳ין, סירופ סמבוק, מלפפון, בזיליקום, נענע, לימון וטוניק",
        prices: 54,
        courseType: "cocktail",
      },
      {
        name: "Summer Gin",
        aliases: ["סאמר ג'ין"],
        description: "ג'ין, קוואנטרו, סירופ אבטיח ומלון, לימון ונענע",
        prices: 54,
        courseType: "cocktail",
      },
      {
        name: "Aperol Spritz",
        aliases: ["אפרול שפריץ", "spritz"],
        description: "אפרול, קאווה, סודה ותפוז",
        prices: 46,
        courseType: "cocktail",
      },
      {
        name: "מוחיטו פסיפלורה",
        aliases: ["mojito", "מוחיטו"],
        description: "רום, לימון, נענע, סירופ פסיפלורה ופרח סמבוק",
        prices: 54,
        courseType: "cocktail",
      },
    ], "cocktail"),
  ];
}
