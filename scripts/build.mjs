import * as esbuild from "esbuild";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "dist", "local-files-plus");
const isWatch = process.argv.includes("--watch");

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></svg>`;

const ACTIVE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><rect x="2.5" y="2.5" width="8.5" height="8.5" rx="1.8"/><rect x="13" y="2.5" width="8.5" height="8.5" rx="1.8"/><rect x="2.5" y="13" width="8.5" height="8.5" rx="1.8"/><rect x="13" y="13" width="8.5" height="8.5" rx="1.8"/></svg>`;

function writeManifest() {
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = {
    name: "Local Files +",
    icon: ICON_SVG,
    "active-icon": ACTIVE_ICON_SVG,
    subfiles: [],
    subfiles_extension: ["extension.js"],
  };
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8"
  );
}

/** @type {import("esbuild").BuildOptions} */
const sharedOptions = {
  bundle: true,
  platform: "browser",
  target: ["chrome116"],
  jsxFactory: "Spicetify.React.createElement",
  jsxFragment: "Spicetify.React.Fragment",
  sourcemap: false,
  minify: !isWatch,
  logLevel: "info",
};

/**
 * Custom App bundle: Spicetify expects a global `render()` function in index.js.
 * We bundle src/app/index.tsx as an IIFE that attaches `render` onto the outer scope.
 * @type {import("esbuild").BuildOptions}
 */
const appBuildOptions = {
  ...sharedOptions,
  entryPoints: [path.join(rootDir, "src", "app", "index.tsx")],
  outfile: path.join(outDir, "index.js"),
  format: "iife",
  globalName: "__LocalFilesPlusApp",
  footer: {
    js: "\nfunction render() { return __LocalFilesPlusApp.render(); }\n",
  },
};

/**
 * Background Extension bundle loaded via manifest.json `subfiles_extension`.
 * @type {import("esbuild").BuildOptions}
 */
const extensionBuildOptions = {
  ...sharedOptions,
  entryPoints: [path.join(rootDir, "src", "extension", "extension.ts")],
  outfile: path.join(outDir, "extension.js"),
  format: "iife",
};

async function run() {
  writeManifest();

  if (isWatch) {
    const appCtx = await esbuild.context(appBuildOptions);
    const extCtx = await esbuild.context(extensionBuildOptions);
    await Promise.all([appCtx.watch(), extCtx.watch()]);
    console.log("[Local Files +] Watching for changes...");
  } else {
    await Promise.all([
      esbuild.build(appBuildOptions),
      esbuild.build(extensionBuildOptions),
    ]);
    console.log(`[Local Files +] Built successfully into ${outDir}`);
  }
}

run().catch((err) => {
  console.error("[Local Files +] Build failed:", err);
  process.exit(1);
});
