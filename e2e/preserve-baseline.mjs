import { constants, copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// Capture only the fixture's masked PNGs, never traces, reports or raw browser state.
const source = fileURLToPath(new URL("./test-results/", import.meta.url));
const target = fileURLToPath(new URL("../.run/before/", import.meta.url));
let saved = 0;
for (const folder of readdirSync(source, { withFileTypes: true })) {
  if (!folder.isDirectory() || !/^(walking-skeleton|entry-regressions)-/.test(folder.name)) continue;
  for (const file of readdirSync(join(source, folder.name), { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".png") || file.name.startsWith("test-failed-")) continue;
    mkdirSync(join(target, folder.name), { recursive: true });
    copyFileSync(join(source, folder.name, file.name), join(target, folder.name, file.name), constants.COPYFILE_EXCL);
    saved++;
  }
}
if (!saved) throw new Error("No baseline screenshots found");
console.log(`Preserved ${saved} masked baseline PNGs`);
