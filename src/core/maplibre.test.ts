import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : []; });

// A static `import maplibregl from "maplibre-gl"` changes how `await import("maplibre-gl")` is bundled and broke the Wells map in production ("r.Map is not a constructor").
test("MapLibre is only loaded with import() through loadMaplibre, or as a type", () => {
  const bad = files("src").filter((file) => file !== join("src", "core", "maplibre.ts") && !file.endsWith(".test.ts")).filter((file) => {
    const source = readFileSync(file, "utf8");
    return /^import\s+(?!type\b)[^;]*from\s+["']maplibre-gl["']/m.test(source) || /import\(\s*["']maplibre-gl["']\s*\)/.test(source.replace(/typeof import\(["']maplibre-gl["']\)/g, ""));
  });
  expect(bad).toEqual([]);
});
