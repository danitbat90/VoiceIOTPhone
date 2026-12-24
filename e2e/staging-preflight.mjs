const expectedProject = "voiceiotwaiter";
const expectedOrigin = "https://voiceiotwaiter.web.app";
const project = String(process.env.STAGING_FIREBASE_PROJECT_ID || expectedProject).trim();
const origin = String(process.env.STAGING_HTTPS_ORIGIN || expectedOrigin).trim().replace(/\/$/, "");
const restaurantId = String(process.env.DEMO_RESTAURANT_ID || "").trim();
const branchId = String(process.env.DEMO_BRANCH_ID || "").trim();

function fail(message) {
  console.error(`STAGING_PREFLIGHT_BLOCKED: ${message}`);
  process.exit(1);
}

if (project !== expectedProject) fail(`project ${project} is not ${expectedProject}`);
if (origin !== expectedOrigin) fail(`origin ${origin} is not ${expectedOrigin}`);
if (project.startsWith("demo-")) fail("refusing emulator project for hosted staging suite");

const managerHtml = await (await fetch(`${origin}/manager/`)).text();
const guestHtml = await (await fetch(`${origin}/g/`)).text();
const managerJs = managerHtml.match(/src="(\/manager\/assets\/[^"]+\.js)"/)?.[1];
const guestJs = guestHtml.match(/src="(\/g\/assets\/[^"]+\.js)"/)?.[1];
if (!managerJs || !guestJs) fail("hosted manager or guest bundle path missing");

const managerBundle = await (await fetch(`${origin}${managerJs}`)).text();
const guestBundle = await (await fetch(`${origin}${guestJs}`)).text();
for (const [name, bundle] of [["manager", managerBundle], ["guest", guestBundle]]) {
  if (!bundle.includes(expectedProject)) fail(`${name} bundle is not bound to ${expectedProject}`);
  if (bundle.includes("demo-voice-iot-waiter")) fail(`${name} bundle points at the emulator project`);
  if (!bundle.includes("europe-west1")) fail(`${name} bundle is missing europe-west1 Functions region`);
}

const writesAllowed = Boolean(
  restaurantId
  && branchId
  && process.env.STAGING_OWNER_EMAIL
  && process.env.STAGING_OWNER_PASSWORD
  && process.env.STAGING_MANAGER_EMAIL
  && process.env.STAGING_MANAGER_PASSWORD
  && process.env.STAGING_ALLOW_REMOTE_WRITES === "true",
);

console.log(JSON.stringify({
  project,
  origin,
  managerBundle: managerJs,
  guestBundle: guestJs,
  restaurantIdConfigured: Boolean(restaurantId),
  branchIdConfigured: Boolean(branchId),
  credentialsConfigured: Boolean(
    process.env.STAGING_OWNER_EMAIL && process.env.STAGING_OWNER_PASSWORD
    && process.env.STAGING_MANAGER_EMAIL && process.env.STAGING_MANAGER_PASSWORD,
  ),
  remoteWritesAllowed: writesAllowed,
}));

if (!writesAllowed) {
  console.log("STAGING_REMOTE_WRITES_PAUSED: demo restaurant/branch IDs, dedicated credentials, or explicit write opt-in are missing.");
}
