/** Retired Dec 14, 2026. Inventory Xpress and product usage now live in inventoryBot/v2 (views built by /workspace/inventory-bot/v2/v2_sync.mjs); nothing writes inventoryBot/main any more. Kept as a no-op so old routine steps still exit 0. */
globalThis.console.log(JSON.stringify({ retired: true, note: "product-usage is retired; inventoryBot/v2 is built by v2_sync.mjs" }));
