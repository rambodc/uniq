import assert from "node:assert/strict";
import { test } from "node:test";

test("the functions entry loads, so a bad export fails before deploy", async () => {
  const loaded = await import("../index.js");
  assert.equal(typeof loaded.inventoryBotXpressBoard, "function");
  assert.equal(typeof loaded.inventoryBotMimBoard, "function");
  assert.equal(typeof loaded.inventoryBotSaveCorrection, "function");
  assert.equal(typeof loaded.inventoryBotUndoCorrection, "function");
  assert.equal(typeof loaded.inventoryBotOpenAppWell, "function");
  assert.equal(typeof loaded.inventoryBotRecomputeXref, "function");
  assert.equal(typeof loaded.inventoryBotOpenXpressWell, "function");
  assert.equal(typeof loaded.inventoryBotOpenMimWell, "function");
  assert.equal(typeof loaded.inventoryBotRequestWellRefresh, "function");
  assert.equal(typeof loaded.inventoryBotGrokSort, "function");
  assert.equal(typeof loaded.submitContactInquiry, "function");
  assert.equal(loaded.voiceChatToken, undefined);
  for (const name of ["photoCheckStatus", "photoCheckConsent", "photoCheckSubmit", "photoCheckQrStart", "photoCheckQrClaim", "getPhotoCheckQr", "setPhotoCheckFrequency", "listActivityLog", "getAccessEntry", "photoCheckCleanup", "getMyFaceId", "requestFaceReset", "listFaceRequests", "approveFaceRequest", "recordSignIn", "getMySettings", "setMyNotifications", "getUser", "searchContactInquiries", "getContactInquiry"]) assert.equal(typeof loaded[name], "function", name);
  for (const name of ["aerVoiceToken", "aerVoiceNote", "aerWellIndexSync", "aerFilesCleanup", "aerAnswerJob"]) assert.equal(typeof loaded[name], "function", name);
});
