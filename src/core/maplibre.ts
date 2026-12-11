/** The one way to load MapLibre. Always `await import()` it (never a static import: that pulls the whole library into the main bundle and changes what a dynamic import returns). */
export async function loadMaplibre(): Promise<typeof import("maplibre-gl")> {
  const loaded = await import("maplibre-gl");
  // Depending on how the bundler wraps this CommonJS/UMD library, the classes are on the module or on its default export.
  return ((loaded as { Map?: unknown }).Map ? loaded : (loaded as unknown as { default: typeof loaded }).default);
}
