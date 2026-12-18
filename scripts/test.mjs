import * as esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const tmpDir = path.join(rootDir, "dist", ".test-tmp");

fs.mkdirSync(tmpDir, { recursive: true });

await esbuild.build({
  entryPoints: [
    path.join(rootDir, "src", "core", "matching.ts"),
    path.join(rootDir, "src", "core", "storage.ts"),
  ],
  outdir: tmpDir,
  bundle: true,
  format: "esm",
  platform: "node",
  target: ["node18"],
});

const result = spawnSync(process.execPath, ["--test", path.join(rootDir, "tests", "core.test.mjs")], {
  stdio: "inherit",
});

fs.rmSync(tmpDir, { recursive: true, force: true });
process.exit(result.status ?? 1);
