#!/usr/bin/env node
/**
 * Apply canonical dietaryTags to menuItems so AI waiter lane filters
 * (דגים / צמחוני / בשרי / …) work from tags, not name guessing.
 *
 * Emulator: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run apply:dietary-tags
 * Live: ALLOW_LIVE_FIREBASE_WRITES=true CONFIRM_FIREBASE_PROJECT_ID=<id> npm run apply:dietary-tags
 */
import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnv() {
  const path = resolve(root, ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv();

const projectId = process.env.VITE_FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || "voiceiotwaiter";
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || "";
const usingEmulator = Boolean(firestoreEmulatorHost);

function isLoopbackHost(hostWithPort) {
  const host = hostWithPort.replace(/^\[|\]$/g, "").split(":")[0].toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

if (usingEmulator && !isLoopbackHost(firestoreEmulatorHost)) {
  throw new Error("Emulator dietary-tag writes are restricted to loopback Firestore hosts.");
}
if (!usingEmulator && (
  process.env.ALLOW_LIVE_FIREBASE_WRITES !== "true"
  || process.env.CONFIRM_FIREBASE_PROJECT_ID !== projectId
)) {
  throw new Error(
    `Refusing live Firebase writes to ${projectId}. Set ALLOW_LIVE_FIREBASE_WRITES=true and CONFIRM_FIREBASE_PROJECT_ID=${projectId}.`,
  );
}

if (!getApps().length) {
  initializeApp({ projectId });
}
const db = getFirestore();

function norm(value) {
  return String(value ?? "").trim().toLocaleLowerCase();
}

function uniqueTags(tags) {
  return [...new Set(tags.map(norm).filter(Boolean))];
}

/** Explicit name overrides for the pilot menu (stable, reviewable). */
const NAME_TAGS = new Map([
  ["herb salmon", ["fish", "pescatarian", "gluten-free"]],
  ["סלמון עשבי תיבול", ["fish", "pescatarian", "gluten-free"]],
  ["פילה טונה צרוב", ["fish", "pescatarian"]],
  ["דניס בתנור", ["fish", "pescatarian", "gluten-free"]],
  ["לברק בלימון ושום", ["fish", "pescatarian", "gluten-free"]],
  ["סטייק פילה מדומדם", ["meat", "gluten-free"]],
  ["סטייק אנטריקוט", ["meat", "gluten-free"]],
  ["סטייק סינטה", ["meat", "gluten-free"]],
  ["סטייק ריב איי", ["meat", "gluten-free"]],
  ["המבורגר demo restaurant", ["meat"]],
  ["שניצל קריספי עם צ׳יפס", ["chicken"]],
  ["שניצל קריספי עם צ'יפס", ["chicken"]],
  ["פסטה רוזה", ["vegetarian", "dairy"]],
  ["חומוס הבית", ["vegan", "vegetarian"]],
  ["סלט ישראלי קצוץ", ["vegan", "vegetarian", "gluten-free"]],
  ["פוקצ'ת הבית של אופה איטלקי / פוקצ'ה לה פמיליה", ["vegan", "vegetarian"]],
  ["קרפצ'יו חציל וקרם יוגורט", ["vegetarian", "dairy"]],
  ["פריטטינה נאפוליטנה", ["vegetarian", "dairy"]],
  ["פולנטה", ["vegetarian", "dairy", "gluten-free"]],
  ["קריספי כרובית", ["vegetarian", "dairy"]],
  ["קממבר צלויה", ["vegetarian", "dairy"]],
  ["טרטר דג ים", ["fish", "pescatarian"]],
  ["פטה כבד וקונפיטורת אגסים שיכורים", ["chicken"]],
  ["קרפצ'ו פילה עגל", ["meat"]],
  ["פנצנלה בוראטה", ["vegetarian", "dairy"]],
  ["עגבניות וקרם גבינת פטה", ["vegetarian", "dairy", "gluten-free"]],
  ["ירוקים וקרם ארוגולה", ["vegetarian", "dairy", "gluten-free"]],
  ["קיסר", ["vegetarian", "dairy"]],
  ["מרקטו", ["vegetarian", "dairy"]],
  ["מרגריטה", ["vegetarian", "dairy"]],
  ["קפרזה", ["vegetarian", "dairy"]],
  ["מלנזנה וגבינת עיזים", ["vegetarian", "dairy"]],
  ["אסאדו ודבש הדרים", ["meat", "dairy"]],
  ["ספייסי פפרוני", ["meat", "dairy"]],
  ["פטה ואבוקדו", ["vegetarian", "dairy"]],
  ["ביאנקה ארטישוק א-לה רומנה", ["vegetarian", "dairy"]],
  ["ביאנקה פונגי בשמל ומוסקט", ["vegetarian", "dairy"]],
  ["ספגטי פומודורו", ["vegetarian", "dairy"]],
  ["ספגטי פומודורו בוראטה", ["vegetarian", "dairy"]],
  ["ספגטי אליו אוליו", ["vegetarian", "dairy"]],
  ["פפרדלה פונגי", ["vegetarian", "dairy"]],
  ["רדיאטורי קרם דלעת", ["vegetarian", "dairy"]],
  ["לינגוויני סלמון", ["fish", "pescatarian", "dairy"]],
  // Guest "בשרי" means meat mains — do not dual-tag shrimp/seafood as meat (pancetta garnish stays in ingredients).
  ["לינגוויני שרימפס פיקנטו", ["fish", "pescatarian", "dairy"]],
  ["קמפנלה קרבונרה", ["meat", "dairy"]],
  ["קמפנלה ראגו בולונז", ["meat"]],
  ["פפרדלה שורט ריבס", ["meat", "dairy"]],
  ["פיצ'י פסטו ג'נובזה", ["vegetarian", "dairy"]],
  ["פיצ'י א-לה לימונה", ["vegetarian", "dairy"]],
  ["ניוקי א-לה קרמה", ["vegetarian", "dairy"]],
  ["ניוקי פילה עגל", ["meat", "dairy"]],
  ["טורטליני גראנה פדאנה", ["vegetarian", "dairy"]],
  ["רביולי ארטישוק ירושלמי", ["vegetarian", "dairy"]],
  ["אנילוטי סלק ומסקרפונה", ["vegetarian", "dairy"]],
  ["ריזוטו פונגי", ["vegetarian", "dairy", "gluten-free"]],
  ["לזניה ראגו בולונז", ["meat", "dairy"]],
  ["פרגית ואורזו בעשבי תיבול", ["chicken", "dairy"]],
  ["שניצל פולו", ["chicken"]],
  ["פילה סלמון רוסטיקו", ["fish", "pescatarian", "dairy", "gluten-free"]],
  ["פילה לברק וריזוטו בחמאת לימון", ["fish", "pescatarian", "dairy"]],
  ["פילה עגל ציידים", ["meat", "dairy"]],
  ["פטטיני פריטי", ["vegan", "vegetarian", "gluten-free"]],
  ["סלט ירוק", ["vegan", "vegetarian", "gluten-free"]],
  ["ירוקים צלויים בחמאת לימון", ["vegetarian", "dairy", "gluten-free"]],
  ["פיצה מרגריטה לילדים", ["vegetarian", "dairy"]],
  ["ספגטי פומודורו לילדים", ["vegan", "vegetarian"]],
  ["ספגטי אלא קרמה לילדים", ["vegetarian", "dairy"]],
  ["ניוקי רוזה / שמנת לילדים", ["vegetarian", "dairy"]],
  ["שניצל לילדים", ["chicken"]],
  ["חזה עוף בגריל לילדים", ["chicken", "gluten-free"]],
  ["פוקצ׳ת הבית טבעונית", ["vegan", "vegetarian"]],
  ["קרפצ'יו חציל טבעוני", ["vegan", "vegetarian"]],
  ["פנצנלה פטה שקדים", ["vegan", "vegetarian"]],
  ["ירוקים ופטה שקדים", ["vegan", "vegetarian", "gluten-free"]],
  ["מרקטו טבעוני", ["vegan", "vegetarian", "gluten-free"]],
  ["מרגריטה טבעונית", ["vegan", "vegetarian"]],
  ["Hawaiian Style טבעוני", ["vegan", "vegetarian"]],
  ["פטה שקדים ואבוקדו טבעוני", ["vegan", "vegetarian"]],
  ["ביאנקה פונגי טבעונית", ["vegan", "vegetarian"]],
  ["קמפנלה פומודורו טבעוני", ["vegan", "vegetarian"]],
  ["רדיאטורי אליו אוליו טבעוני", ["vegan", "vegetarian"]],
  ["פטוצ׳יני תרד פונגי טבעוני", ["vegan", "vegetarian"]],
  ["ריזוטו פונגי טבעוני", ["vegan", "vegetarian", "gluten-free"]],
  ["פטטיני פריטי טבעוני", ["vegan", "vegetarian", "gluten-free"]],
  ["סלט ירוק טבעוני", ["vegan", "vegetarian", "gluten-free"]],
  ["ירוקים צלויים טבעוני", ["vegan", "vegetarian", "gluten-free"]],
  ["קראנץ' שוקולד ובייגלה מלוח טבעוני", ["vegan", "vegetarian"]],
  ["תותים מסקרפונה טבעוני", ["vegan", "vegetarian"]],
  ["תותים מסקרפונה", ["vegetarian", "dairy"]],
  ["פסטה טורצ'יו לילדים טבעוני", ["vegan", "vegetarian"]],
  ["פיצה מרגריטה לילדים טבעונית", ["vegan", "vegetarian"]],
  ["פפסי", ["vegan", "vegetarian", "gluten-free"]],
  ["פפסי מקס", ["vegan", "vegetarian", "gluten-free"]],
  ["מירנדה", ["vegan", "vegetarian", "gluten-free"]],
  ["7UP", ["vegan", "vegetarian", "gluten-free"]],
  ["DIET 7UP", ["vegan", "vegetarian", "gluten-free"]],
  ["מים מינרלים סאן בנדטו", ["vegan", "vegetarian", "gluten-free"]],
  ["מים מינרלים סאן בנדטו קטן", ["vegan", "vegetarian", "gluten-free"]],
  ["מים מינרלים סאן בנדטו גדול", ["vegan", "vegetarian", "gluten-free"]],
  ["תפוזים", ["vegan", "vegetarian", "gluten-free"]],
  ["לימונדה", ["vegan", "vegetarian", "gluten-free"]],
  ["סיידר צלול", ["vegan", "vegetarian", "gluten-free"]],
  ["סאן פלגרינו / טעמים", ["vegan", "vegetarian", "gluten-free"]],
  ["בירה שחורה", ["vegan", "vegetarian"]],
  ["בקרדי לבן", ["vegan", "vegetarian"]],
  ["מיץ ענבים", ["vegan", "vegetarian", "gluten-free"]],
  ["מיץ אשכוליות", ["vegan", "vegetarian", "gluten-free"]],
  ["טירמיסו", ["vegetarian", "dairy"]],
  ["פאי לימון ושקדים", ["vegetarian"]],
  ["קרם ברולה", ["vegetarian", "dairy"]],
  ["קסטה סיציליאנית", ["vegetarian", "dairy"]],
  ["נמסיס", ["vegetarian", "dairy"]],
  ["קראנץ' שוקולד ובייגלה מלוח", ["vegan", "vegetarian"]],
  ["תותים מסקרפונה", ["vegetarian", "dairy"]],
  ["הגלידה של ויוינו", ["vegan", "vegetarian"]],
  ["אפוגטו קלאסי", ["vegetarian", "dairy"]],
  ["פלאפל בפיתה", ["vegan", "vegetarian"]],
  ["שניצל ירקות", ["vegetarian"]],
  ["כרובית צלויה בטחינה", ["vegan", "vegetarian", "gluten-free"]],
  ["שקשוקה קלאסית", ["vegetarian"]],
  ["מוסקה ירקות", ["vegetarian", "gluten-free", "dairy"]],
  ["פטריות פורטובלו ממולאות", ["vegetarian", "gluten-free", "dairy"]],
  ["מלבי פיסטוק", ["vegetarian", "dairy"]],
]);

function inferTags(item) {
  const name = norm(item.name);
  if (NAME_TAGS.has(name)) return [...NAME_TAGS.get(name)];

  const allergens = (item.allergens ?? []).map(norm);
  const existing = (item.dietaryTags ?? []).map(norm);
  const tags = new Set(existing);

  if (allergens.includes("fish") || /סלמון|טונה|דניס|לברק|salmon|tuna|fish|דג/.test(name)) {
    tags.add("fish");
    tags.add("pescatarian");
  }
  // Whole-token "בקר" only — "בקרדי" must not become meat.
  if (
    /סטייק|המבורגר|אנטריקוט|סינטה|ריב איי|steak|burger|hamburger|\bmeat\b/.test(name)
    || /(?:^|[^\p{L}])בקר(?:$|[^\p{L}])/u.test(name)
  ) {
    tags.add("meat");
  }
  if (/שניצל|עוף|chicken|schnitzel/.test(name) && !/ירקות|vegetable/.test(name)) {
    tags.add("chicken");
  }
  if (/חומוס|פלאפל|hummus|falafel/.test(name)) {
    tags.add("vegan");
    tags.add("vegetarian");
  }
  if (/פסטה|pasta|שקשוקה|מלבי|גבינה|קפוצ׳ינו|קפה הפוך|קפה קר/.test(name) && !tags.has("meat") && !tags.has("fish") && !tags.has("chicken")) {
    tags.add("vegetarian");
  }
  if (/מלבי|פסטה רוזה|מוסקה|פטריות|קפוצ׳ינו|קפה הפוך|קפה קר|שקשוקה/.test(name)) {
    tags.add("dairy");
  }
  if (/סודה|קולה|ספרייט|פאנטה|מירנדה|סבן אפ|7up|פפסי|pepsi|לימונדה|סאן פלגרינו|סאן בנדטו|תפוזים|ענבים|אשכוליות|סיידר|בירה שחורה|אספרסו|קפה שחור/.test(name)) {
    tags.add("vegan");
    tags.add("vegetarian");
    tags.add("gluten-free");
  }

  return uniqueTags([...tags]);
}

async function main() {
  const snap = await db.collection("menuItems").get();
  let updated = 0;
  let unchanged = 0;
  const batch = db.batch();
  const changes = [];

  for (const doc of snap.docs) {
    const data = doc.data();
    const next = uniqueTags(inferTags(data));
    const prev = uniqueTags(data.dietaryTags ?? []);
    const same = next.length === prev.length && next.every((tag) => prev.includes(tag));
    if (same) {
      unchanged += 1;
      continue;
    }
    batch.set(doc.ref, {
      dietaryTags: next,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    updated += 1;
    changes.push({ id: doc.id, name: data.name, from: prev, to: next });
  }

  if (updated) await batch.commit();

  console.log(`dietaryTags apply complete for ${projectId}${usingEmulator ? " (emulator)" : ""}.`);
  console.log(`Updated ${updated}, unchanged ${unchanged}.`);
  for (const row of changes) {
    console.log(`- ${row.name}: [${row.from.join(", ")}] → [${row.to.join(", ")}]`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
