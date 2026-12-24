import { test } from "@playwright/test";

const journeys = [
  ["S01", "R05 R08", "Open table, QR join, refresh, rejoin, new party isolation"],
  ["S02", "R14 R15", "Create dish with free and paid options, archive, restore, keep history"],
  ["S03", "R53 R58", "Custom station assignment, pause, fallback routing"],
  ["S04", "R17 R25 R26 R28", "Chat and menu orders, allergy, alcohol, quantity, rejection"],
  ["S05", "R55 R56 R57", "Ready, collect, serve, undo pickup, clearing correction"],
  ["S06", "R34 R35", "Food and non-food complaints, remake decline and accept"],
  ["S07", "R31 R39", "Three-way split totaling 4000 agorot and allocation lock"],
  ["S08", "R40 R42 R75", "Cash request, cancel, collect, undo, receipt, end of day"],
  ["S09", "R20 R74", "Disconnect during submit and payment confirmation"],
  ["S10", "R61 R62", "Manager incidents, simultaneous alerts, deep links"],
  ["S11", "R01 R48 R51", "Revoke station device and tenant isolation"],
  ["S12", "R09 R50 R71 R73", "Languages, RTL, station labels, accessibility layouts"],
] as const;

function writesAllowed() {
  return process.env.STAGING_ALLOW_REMOTE_WRITES === "true"
    && Boolean(process.env.DEMO_RESTAURANT_ID?.trim())
    && Boolean(process.env.DEMO_BRANCH_ID?.trim())
    && Boolean(process.env.STAGING_OWNER_EMAIL && process.env.STAGING_OWNER_PASSWORD)
    && Boolean(process.env.STAGING_MANAGER_EMAIL && process.env.STAGING_MANAGER_PASSWORD);
}

for (const [id, requirements, title] of journeys) {
  test(`${id} ${requirements} ${title}`, async () => {
    test.skip(!writesAllowed(), "BLOCKED: demo restaurant/branch IDs, dedicated staging credentials, dedicated test tables, or explicit write opt-in are missing. Remote writes paused.");
    throw new Error("Remote staging writes are not implemented against shared demo tables.");
  });
}
