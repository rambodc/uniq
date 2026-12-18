import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Photo check self-hosts MediaPipe's WASM (public/mediapipe/wasm, not committed) so the face detector needs no third-party CDN. */
function mediapipeWasm(): Plugin {
  return {
    name: "mediapipe-wasm",
    buildStart() {
      const here = fileURLToPath(new URL(".", import.meta.url));
      const from = `${here}node_modules/@mediapipe/tasks-vision/wasm`, to = `${here}public/mediapipe/wasm`;
      mkdirSync(to, { recursive: true });
      for (const file of ["vision_wasm_internal.js", "vision_wasm_internal.wasm", "vision_wasm_module_internal.js", "vision_wasm_module_internal.wasm"]) if (existsSync(`${from}/${file}`)) copyFileSync(`${from}/${file}`, `${to}/${file}`);
    },
  };
}
/** Stamps every production build with a unique ID: baked into the bundle as __APP_BUILD_ID__ and written to
 *  dist/version.json, so open tabs can notice a new deploy (src/core/versionCheck.ts). Dev builds use "dev" and never check. */
function buildVersionStamp(): Plugin {
  let buildId = "dev", builtAt = "", outDir = "dist";
  return {
    name: "build-version-stamp",
    config(_cfg, { command }) {
      if (command === "build") {
        let sha = "";
        try { sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { /* no git */ }
        builtAt = new Date().toISOString();
        buildId = builtAt.replace(/[-:.]/g, "").slice(0, 15) + (sha ? "-" + sha : "") + "-" + Math.random().toString(36).slice(2, 8);
      }
      return { define: { __APP_BUILD_ID__: JSON.stringify(buildId) } };
    },
    configResolved(cfg) { outDir = resolve(cfg.root, cfg.build.outDir); },
    closeBundle() {
      if (buildId === "dev") return;
      mkdirSync(outDir, { recursive: true });
      writeFileSync(resolve(outDir, "version.json"), JSON.stringify({ buildId, builtAt }) + "\n");
    },
  };
}
export default defineConfig({plugins:[react(),mediapipeWasm(),buildVersionStamp()],build:{outDir:"dist"}});
