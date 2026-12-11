import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : []; });

// A static `import maplibregl from "maplibre-gl"` changes how `await import("maplibre-gl")` is bundled and broke the Wells map in production ("r.Map is not a constructor").
// A static import of maplibre-gl.css moves it into the main stylesheet, ahead of wells.css, and the Wells cluster bubbles (DOM markers) draw in the wrong places.
test("MapLibre and its CSS are only loaded with import() (JS through loadMaplibre), or as a type", () => {
  const bad = files("src").filter((file) => file !== join("src", "core", "maplibre.ts") && !file.endsWith(".test.ts")).filter((file) => {
    const source = readFileSync(file, "utf8");
    return /^import\s+(?!type\b)[^;]*from\s+["']maplibre-gl["']/m.test(source) || /^import\s+["']maplibre-gl\/dist\/maplibre-gl\.css["']/m.test(source) || /import\(\s*["']maplibre-gl["']\s*\)/.test(source.replace(/typeof import\(["']maplibre-gl["']\)/g, ""));
  });
  expect(bad).toEqual([]);
});
