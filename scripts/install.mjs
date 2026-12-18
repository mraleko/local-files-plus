import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distAppDir = path.join(rootDir, "dist", "local-files-plus");

function resolveSpicetifyUserdataDir() {
  try {
    const out = execSync("spicetify path userdata", { encoding: "utf8" }).trim();
    if (out) return out;
  } catch {
    // Fall back to standard OS locations
  }

  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "spicetify");
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "spicetify");
}

if (!fs.existsSync(path.join(distAppDir, "index.js"))) {
  console.error("[Local Files +] dist/local-files-plus/index.js not found. Run `npm run build` first.");
  process.exit(1);
}

const userdataDir = resolveSpicetifyUserdataDir();
const targetDir = path.join(userdataDir, "CustomApps", "local-files-plus");

fs.mkdirSync(targetDir, { recursive: true });
fs.cpSync(distAppDir, targetDir, { recursive: true });

console.log(`[Local Files +] Copied Custom App to: ${targetDir}`);
console.log("");
console.log("Next, enable and apply in Spicetify:");
console.log("  spicetify config custom_apps local-files-plus");
console.log("  spicetify apply");
