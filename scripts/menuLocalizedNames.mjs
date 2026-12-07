/** Stable guest-facing names for the demo menu. The Hebrew `name` stays the kitchen name. */
function L(en, ru, fr, ar, es) {
  return { en, ru, fr, ar, es };
}

const NAMES = {
  "פוקצ'ת הבית של אופה איטלקי / פוקצ'ה לה פמיליה": L("House focaccia / Focaccia La Famiglia", "Домашняя фокачча / Фокачча Ла Фамилья", "Focaccia de la maison / Focaccia La Famiglia", "فوكاتشا البيت / فوكاتشا لا فاميليا", "Focaccia de la casa / Focaccia La Famiglia"),
  "קרפצ'יו חציל וקרם יוגורט": L("Eggplant carpaccio with yogurt cream", "Карпаччо из баклажана с йогуртовым кремом", "Carpaccio d'aubergine et crème de yaourt", "كارباتشو باذنجان مع كريمة الزبادي", "Carpaccio de berenjena con crema de yogur"),
  "פריטטינה נאפוליטנה": L("Neapolitan frittatina", "Неаполитанская фриттатина", "Frittatina napolitaine", "فريتاتينا نابولية", "Frittatina napolitana"),
  "פולנטה": L("Polenta", "Полента", "Polenta", "بولينتا", "Polenta"),
  "קריספי כרובית": L("Crispy cauliflower", "Хрустящая цветная капуста", "Chou-fleur croustillant", "قرنبيط مقرمش", "Coliflor crujiente"),
  "קממבר צלויה": L("Roasted Camembert", "Запечённый камамбер", "Camembert rôti", "كامامبير مشوي", "Camembert asado"),
  "טרטר דג ים": L("Sea fish tartare", "Тартар из морской рыбы", "Tartare de poisson de mer", "تارتار سمك بحري", "Tartar de pescado de mar"),
  "פטה כבד וקונפיטורת אגסים שיכורים": L("Liver pâté with drunken pear jam", "Паштет из печени с вареньем из пьяной груши", "Pâté de foie et confiture de poires", "باتيه كبد مع مربى الكمثرى", "Paté de hígado con mermelada de pera"),
  "קרפצ'ו פילה עגל": L("Veal fillet carpaccio", "Карпаччо из телячьей вырезки", "Carpaccio de filet de veau", "كارباتشو فيليه عجل", "Carpaccio de solomillo de ternera"),
  "פנצנלה בוראטה": L("Panzanella with burrata", "Панцанелла с бурратой", "Panzanella à la burrata", "بانزانيلا مع بوراتا", "Panzanella con burrata"),
  "עגבניות וקרם גבינת פטה": L("Tomatoes and feta cream", "Помидоры с кремом из феты", "Tomates et crème de feta", "طماطم مع كريمة الفيتا", "Tomates y crema de feta"),
  "ירוקים וקרם ארוגולה": L("Greens with arugula cream", "Зелень с кремом из рукколы", "Salade verte et crème de roquette", "خضار مع كريمة الجرجير", "Verdes con crema de rúcula"),
  "קיסר": L("Caesar salad", "Салат Цезарь", "Salade César", "سلطة سيزر", "Ensalada César"),
  "מרקטו": L("Mercato", "Меркато", "Mercato", "\u0645\u064a\u0631\u0643\u0627\u062a\u0648", "Mercato"),
  "מרגריטה": L("Margherita", "Маргарита", "Margherita", "مارغريتا", "Margherita"),
  "קפרזה": L("Caprese", "Капрезе", "Caprese", "كابريزي", "Caprese"),
  "מלנזנה וגבינת עיזים": L("Eggplant with goat cheese", "Баклажан с козьим сыром", "Aubergine et fromage de chèvre", "باذنجان مع جبن الماعز", "Berenjena con queso de cabra"),
  "אסאדו ודבש הדרים": L("Asado with citrus honey", "Асадо с цитрусовым мёдом", "Asado au miel d'agrumes", "أسادو مع عسل الحمضيات", "Asado con miel de cítricos"),
  "ספייסי פפרוני": L("Spicy pepperoni", "Острая пепперони", "Pepperoni épicé", "بيبروني حار", "Pepperoni picante"),
  "פטה ואבוקדו": L("Feta and avocado", "Фета и авокадо", "Feta et avocat", "فيتا وأفوكادو", "Feta y aguacate"),
  "ביאנקה ארטישוק א-לה רומנה": L("Bianca artichoke alla romana", "Бьянка с артишоком по-римски", "Bianca artichaut alla romana", "بيانكا خرشوف على الطريقة الرومانية", "Bianca de alcachofa a la romana"),
  "ביאנקה פונגי בשמל ומוסקט": L("Bianca mushroom, béchamel and muscat", "Бьянка с грибами, бешамель и мускатом", "Bianca champignons, béchamel et muscat", "بيانكا فطر مع البشاميل والمسكات", "Bianca de setas, bechamel y moscatel"),
  "ספגטי פומודורו": L("Spaghetti pomodoro", "Спагетти помодоро", "Spaghetti pomodoro", "سباغيتي بومودورو", "Espaguetis pomodoro"),
  "ספגטי פומודורו בוראטה": L("Spaghetti pomodoro with burrata", "Спагетти помодоро с бурратой", "Spaghetti pomodoro et burrata", "سباغيتي بومودورو مع بوراتا", "Espaguetis pomodoro con burrata"),
  "ספגטי אליו אוליו": L("Spaghetti aglio e olio", "Спагетти альо э олио", "Spaghetti aglio e olio", "سباغيتي بالثوم والزيت", "Espaguetis aglio e olio"),
  "פפרדלה פונגי": L("Pappardelle with mushrooms", "Папарделле с грибами", "Pappardelle aux champignons", "بابارديلي بالفطر", "Pappardelle con setas"),
  "רדיאטורי קרם דלעת": L("Radiatori with pumpkin cream", "Радиатори с тыквенным кремом", "Radiatori à la crème de potiron", "رادياتوري بكريمة اليقطين", "Radiatori con crema de calabaza"),
  "לינגוויני סלמון": L("Linguine with salmon", "Лингвини с лососем", "Linguine au saumon", "لينغويني بالسلمون", "Linguine con salmón"),
  "לינגוויני שרימפס פיקנטו": L("Linguine shrimp piccante", "Лингвини с креветками пиканте", "Linguine aux crevettes piccante", "لينغويني روبيان بيكاتني", "Linguine con gambas piccanti"),
  "קמפנלה קרבונרה": L("Campanelle carbonara", "Кампанелле карбонара", "Campanelle carbonara", "كامبانيلي كاربونارا", "Campanelle carbonara"),
  "קמפנלה ראגו בולונז": L("Campanelle ragù Bolognese", "Кампанелле рагу болоньезе", "Campanelle ragù bolognaise", "كامبانيلي راغو بولونيز", "Campanelle ragú a la boloñesa"),
  "פפרדלה שורט ריבס": L("Pappardelle short ribs", "Папарделле с короткими рёбрами", "Pappardelle aux short ribs", "بابارديلي بأضلاع قصيرة", "Pappardelle de costillas"),
  "פיצ'י פסטו ג'נובזה": L("Pici pesto Genovese", "Пичи с песто дженовезе", "Pici pesto genovese", "بيتشي بيستو جنوي", "Pici pesto genovés"),
  "פיצ'י א-לה לימונה": L("Pici al limone", "Пичи аль лимоне", "Pici al limone", "بيتشي بالليمون", "Pici al limone"),
  "ניוקי א-לה קרמה": L("Gnocchi alla crema", "Ньокки со сливками", "Gnocchi alla crema", "نيوكي بالكريمة", "Ñoquis a la crema"),
  "ניוקי פילה עגל": L("Gnocchi with veal fillet", "Ньокки с телячьей вырезкой", "Gnocchi au filet de veau", "نيوكي مع فيليه العجل", "Ñoquis con solomillo de ternera"),
  "טורטליני גראנה פדאנה": L("Tortellini Grana Padano", "Тортеллини Грана Падано", "Tortellini Grana Padano", "تورتيليني غرانا بادانو", "Tortellini Grana Padano"),
  "רביולי ארטישוק ירושלמי": L("Jerusalem artichoke ravioli", "Равиоли с топинамбуром", "Ravioli au topinambour", "رافيولي خرشوف القدس", "Ravioli de aguaturma"),
  "אנילוטי סלק ומסקרפונה": L("Agnolotti with beet and mascarpone", "Аньолотти со свёклой и маскарпоне", "Agnolotti betterave et mascarpone", "أنيولوتي شمندر وماسكاربوني", "Agnolotti de remolacha y mascarpone"),
  "ריזוטו פונגי": L("Mushroom risotto", "Ризотто с грибами", "Risotto aux champignons", "ريزوتو بالفطر", "Risotto de setas"),
  "לזניה ראגו בולונז": L("Lasagna ragù Bolognese", "Лазанья рагу болоньезе", "Lasagnes ragù bolognaise", "لازانيا راغو بولونيز", "Lasaña ragú a la boloñesa"),
  "פרגית ואורזו בעשבי תיבול": L("Young chicken and orzo with herbs", "Цыплёнок и орзо с травами", "Jeune poulet et orzo aux herbes", "دجاجة صغيرة وأورزو بالأعشاب", "Pollo joven y orzo con hierbas"),
  "שניצל פולו": L("Chicken schnitzel", "Куриный шницель", "Escalope de poulet", "شنيتسل دجاج", "Escalope de pollo"),
  "פילה סלמון רוסטיקו": L("Rustic salmon fillet", "Филе лосося по-деревенски", "Filet de saumon rustique", "فيليه سلمون ريفي", "Filete de salmón rústico"),
  "פילה לברק וריזוטו בחמאת לימון": L("Sea bass fillet and lemon-butter risotto", "Филе сибаса и ризотто на лимонном масле", "Filet de bar et risotto au beurre citronné", "فيليه قاروص وريزوتو بزبدة الليمون", "Lubina y risotto con mantequilla de limón"),
  "פילה עגל ציידים": L("Veal fillet cacciatore", "Телячья вырезка каччаторе", "Filet de veau cacciatore", "فيليه عجل كاتشاتوري", "Solomillo de ternera cacciatore"),
  "פטטיני פריטי": L("Fettuccine fritti", "Фетучини фритти", "Fettuccine fritti", "فيتوتشيني فريتي", "Fettuccine fritti"),
  "סלט ירוק": L("Green salad", "Зелёный салат", "Salade verte", "سلطة خضراء", "Ensalada verde"),
  "ירוקים צלויים בחמאת לימון": L("Greens roasted in lemon butter", "Зелень в лимонном масле", "Légumes verts rôtis au beurre citronné", "خضار مشوية بزبدة الليمون", "Verdes asados con mantequilla de limón"),
  "פיצה מרגריטה לילדים": L("Margherita pizza for kids", "Пицца Маргарита для детей", "Pizza Margherita pour enfants", "بيتزا مارغريتا للأطفال", "Pizza Margherita para niños"),
  "ספגטי פומודורו לילדים": L("Spaghetti pomodoro for kids", "Спагетти помодоро для детей", "Spaghetti pomodoro pour enfants", "سباغيتي بومودورو للأطفال", "Espaguetis pomodoro para niños"),
  "ספגטי אלא קרמה לילדים": L("Spaghetti alla crema for kids", "Спагетти со сливками для детей", "Spaghetti alla crema pour enfants", "سباغيتي بالكريمة للأطفال", "Espaguetis a la crema para niños"),
  "ניוקי רוזה / שמנת לילדים": L("Gnocchi rosa or cream for kids", "Ньокки роза или сливки для детей", "Gnocchi rosa ou crème pour enfants", "نيوكي روزا أو كريمة للأطفال", "Ñoquis rosa o nata para niños"),
  "שניצל לילדים": L("Schnitzel for kids", "Шницель для детей", "Escalope pour enfants", "شنيتسل للأطفال", "Escalope para niños"),
  "חזה עוף בגריל לילדים": L("Grilled chicken breast for kids", "Куриная грудка на гриле для детей", "Blanc de poulet grillé pour enfants", "صدر دجاج مشوي للأطفال", "Pechuga de pollo a la parrilla para niños"),
  "פוקצ׳ת הבית טבעונית": L("Vegan house focaccia", "Веганская домашняя фокачча", "Focaccia de la maison végane", "فوكاتشا البيت النباتية", "Focaccia de la casa vegana"),
  "קרפצ'יו חציל טבעוני": L("Vegan eggplant carpaccio", "Веганское карпаччо из баклажана", "Carpaccio d'aubergine végan", "كارباتشو باذنجان نباتي", "Carpaccio de berenjena vegano"),
  "פנצנלה פטה שקדים": L("Panzanella with almond feta", "Панцанелла с миндальной фетой", "Panzanella feta d'amande", "بانزانيلا فيتا اللوز", "Panzanella con feta de almendra"),
  "ירוקים ופטה שקדים": L("Greens and almond feta", "Зелень и миндальная фета", "Salade verte et feta d'amande", "خضار وفيتا اللوز", "Verdes y feta de almendra"),
  "מרקטו טבעוני": L("Vegan Mercato", "Веганский Меркато", "Mercato végan", "\u0645\u064a\u0631\u0643\u0627\u062a\u0648 \u0646\u0628\u0627\u062a\u064a", "Mercato vegano"),
  "מרגריטה טבעונית": L("Vegan Margherita", "Веганская Маргарита", "Margherita végane", "مارغريتا نباتية", "Margherita vegana"),
  "Hawaiian Style טבעוני": L("Vegan Hawaiian style", "Веганская гавайская", "Hawaiian style végan", "هاواي نباتي", "Hawaiana vegana"),
  "פטה שקדים ואבוקדו טבעוני": L("Vegan almond feta and avocado", "Веганская миндальная фета и авокадо", "Feta d'amande et avocat véganes", "فيتا اللوز والأفوكادو النباتية", "Feta de almendra y aguacate veganos"),
  "ביאנקה פונגי טבעונית": L("Vegan mushroom bianca", "Веганская бьянка с грибами", "Bianca aux champignons végane", "بيانكا الفطر النباتية", "Bianca de setas vegana"),
  "קמפנלה פומודורו טבעוני": L("Vegan campanelle pomodoro", "Веганские кампанелле помодоро", "Campanelle pomodoro véganes", "كامبانيلي بومودورو نباتي", "Campanelle pomodoro veganas"),
  "רדיאטורי אליו אוליו טבעוני": L("Vegan radiatori aglio e olio", "Веганские радиатори альо э олио", "Radiatori aglio e olio véganes", "رادياتوري بالثوم والزيت النباتي", "Radiatori aglio e olio veganos"),
  "פטוצ׳יני תרד פונגי טבעוני": L("Vegan fettuccine with spinach and mushrooms", "Веганские фетучини со шпинатом и грибами", "Fettuccine épinards et champignons véganes", "فيتوتشيني سبانخ وفطر نباتي", "Fettuccine de espinacas y setas veganos"),
  "ריזוטו פונגי טבעוני": L("Vegan mushroom risotto", "Веганское ризотто с грибами", "Risotto aux champignons végan", "ريزوتو الفطر النباتي", "Risotto de setas vegano"),
  "פטטיני פריטי טבעוני": L("Vegan fettuccine fritti", "Веганские фетучини фритти", "Fettuccine fritti véganes", "فيتوتشيني فريتي نباتي", "Fettuccine fritti veganos"),
  "סלט ירוק טבעוני": L("Vegan green salad", "Веганский зелёный салат", "Salade verte végane", "سلطة خضراء نباتية", "Ensalada verde vegana"),
  "ירוקים צלויים טבעוני": L("Vegan roasted greens", "Веганская запечённая зелень", "Légumes verts rôtis véganes", "خضار مشوية نباتية", "Verdes asados veganos"),
  "פסטה טורצ'יו לילדים טבעוני": L("Vegan torchio pasta for kids", "Веганская паста торкио для детей", "Pâtes torchio véganes pour enfants", "باستا توركيو نباتية للأطفال", "Pasta torchio vegana para niños"),
  "פיצה מרגריטה לילדים טבעונית": L("Vegan Margherita pizza for kids", "Веганская пицца Маргарита для детей", "Pizza Margherita végane pour enfants", "بيتزا مارغريتا نباتية للأطفال", "Pizza Margherita vegana para niños"),
  "פפסי": L("Pepsi", "Пепси", "Pepsi", "بيبسي", "Pepsi"),
  "פפסי מקס": L("Pepsi Max", "Пепси Макс", "Pepsi Max", "بيبسي ماكس", "Pepsi Max"),
  "מירנדה": L("Mirinda", "Миринда", "Mirinda", "ميريندا", "Mirinda"),
  "7UP": L("7UP", "7UP", "7UP", "سفن أب", "7UP"),
  "DIET 7UP": L("Diet 7UP", "Диетический 7UP", "7UP light", "دايت سفن أب", "7UP light"),
  "מים מינרלים סאן בנדטו קטן": L("San Benedetto mineral water, small", "Минеральная вода Сан Бенедетто, маленькая", "Eau minérale San Benedetto, petite", "مياه سان بينيديتو صغيرة", "Agua mineral San Benedetto pequeña"),
  "מים מינרלים סאן בנדטו גדול": L("San Benedetto mineral water, large", "Минеральная вода Сан Бенедетто, большая", "Eau minérale San Benedetto, grande", "مياه سان بينيديتو كبيرة", "Agua mineral San Benedetto grande"),
  "תפוזים": L("Orange juice", "Апельсиновый сок", "Jus d'orange", "عصير برتقال", "Zumo de naranja"),
  "לימונדה": L("Lemonade", "Лимонад", "Limonade", "ليمونادة", "Limonada"),
  "סיידר צלול": L("Clear apple cider", "Прозрачный яблочный сидр", "Cidre de pomme clair", "سيدر تفاح صافٍ", "Sidra de manzana clara"),
  "סאן פלגרינו / טעמים": L("San Pellegrino / flavored", "Сан Пеллегрино / со вкусом", "San Pellegrino / aromatisée", "سان بيليغرينو / بنكهات", "San Pellegrino / sabores"),
  "בירה שחורה": L("Black beer", "Тёмное пиво", "Bière brune", "بيرة سوداء", "Cerveza negra"),
  "מיץ ענבים": L("Grape juice", "Виноградный сок", "Jus de raisin", "عصير عنب", "Zumo de uva"),
  "מיץ אשכוליות": L("Grapefruit juice", "Грейпфрутовый сок", "Jus de pamplemousse", "عصير جريب فروت", "Zumo de pomelo"),
  "טירמיסו": L("Tiramisu", "Тирамису", "Tiramisu", "تيراميسو", "Tiramisú"),
  "פאי לימון ושקדים": L("Lemon and almond tart", "Лимонный тарт с миндалём", "Tarte citron et amandes", "تارت الليمون واللوز", "Tarta de limón y almendra"),
  "קרם ברולה": L("Crème brûlée", "Крем-брюле", "Crème brûlée", "كريم بروليه", "Crema catalana"),
  "קסטה סיציליאנית": L("Sicilian cassata", "Сицилийская кассата", "Cassata sicilienne", "كاساتا صقلية", "Cassata siciliana"),
  "נמסיס": L("Nemesis", "Немезида", "Nemesis", "نيميسيس", "Némesis"),
  "קראנץ' שוקולד ובייגלה מלוח": L("Chocolate and pretzel crunch", "Шоколадный кранч с кренделем", "Crunch chocolat et bretzel", "كرانش الشوكولاتة والبريتزل", "Crunch de chocolate y pretzel"),
  "תותים מסקרפונה": L("Strawberries and mascarpone", "Клубника с маскарпоне", "Fraises et mascarpone", "فراولة وماسكاربوني", "Fresas y mascarpone"),
  "תותים מסקרפונה טבעוני": L("Vegan strawberries and mascarpone", "Веганская клубника с маскарпоне", "Fraises et mascarpone véganes", "فراولة وماسكاربوني نباتي", "Fresas y mascarpone veganos"),
  "הגלידה של ויוינו": L("Vivino gelato", "Джелато Vivino", "Gelato Vivino", "جيلاتو فيفينو", "Gelato Vivino"),
  "אפוגטו קלאסי": L("Classic affogato", "Классический аффогато", "Affogato classique", "أفوجاتو كلاسيكي", "Affogato clásico"),
  "כוס מים": L("Glass of water", "Стакан воды", "Verre d'eau", "كوب ماء", "Vaso de agua"),
  "חשבון": L("Bill", "Счёт", "Addition", "الحساب", "Cuenta"),
  "סכו״ם": L("Cutlery", "Приборы", "Couverts", "أدوات المائدة", "Cubiertos"),
  "פריט חסר": L("Missing item", "Не хватает позиции", "Article manquant", "عنصر ناقص", "Falta un artículo"),
  "קריאה למלצר": L("Call a waiter", "Позвать официанта", "Appeler un serveur", "نداء النادل", "Llamar al camarero"),
  "קריאה למנהל": L("Call a manager", "Позвать менеджера", "Appeler un responsable", "نداء المدير", "Llamar al encargado"),
  "בטיחות / אלרגיה": L("Safety / allergy", "Безопасность / аллергия", "Sécurité / allergie", "سلامة / حساسية", "Seguridad / alergia"),
  "אחר": L("Other", "Другое", "Autre", "أخرى", "Otro"),
};

export function demoLocalizedNames(name) {
  return NAMES[String(name ?? "")] ?? {};
}

export function localizedNamesPatch(item) {
  const extra = item?.localizedNames && typeof item.localizedNames === "object" && !Array.isArray(item.localizedNames)
    ? item.localizedNames
    : {};
  const merged = { ...demoLocalizedNames(item?.name), ...extra };
  const clean = {};
  for (const [key, raw] of Object.entries(merged)) {
    const code = String(key).trim().toLowerCase().split(/[-_]/)[0];
    const text = String(raw ?? "").trim();
    if (!/^[a-z]{2,3}$/.test(code) || code === "he" || !text || text.length > 160) continue;
    clean[code] = text;
  }
  return Object.keys(clean).length ? { localizedNames: clean } : {};
}
