import { copyFileSync, existsSync, mkdirSync } from "node:fs";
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
export default defineConfig({plugins:[react(),mediapipeWasm()],build:{outDir:"dist"}});
