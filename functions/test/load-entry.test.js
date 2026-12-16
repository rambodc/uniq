import assert from "node:assert/strict";
import { test } from "node:test";

test("the functions entry loads, so a bad export fails before deploy", async () => {
  const loaded = await import("../index.js");
  for (const name of ["inventoryBotTickets", "inventoryBotTicket", "inventoryBotSearchWells", "inventoryBotSetTicketWell"]) assert.equal(typeof loaded[name], "function", name);
  for (const name of ["inventoryBotXpressBoard", "inventoryBotMimBoard", "inventoryBotMoveTicket", "inventoryBotLinkAppWell", "inventoryBotGrokSort"]) assert.equal(loaded[name], undefined, name);
  assert.equal(typeof loaded.submitContactInquiry, "function");
  assert.equal(loaded.voiceChatToken, undefined);
  for (const name of ["photoCheckStatus", "photoCheckConsent", "photoCheckSubmit", "photoCheckQrStart", "photoCheckQrClaim", "getPhotoCheckQr", "setPhotoCheckFrequency", "listActivityLog", "getAccessEntry", "photoCheckCleanup", "getMyFaceId", "requestFaceReset", "listFaceRequests", "approveFaceRequest", "recordSignIn", "getMySettings", "setMyNotifications", "getUser", "searchContactInquiries", "getContactInquiry"]) assert.equal(typeof loaded[name], "function", name);
  for (const name of ["aerStatus", "aerAsk", "aerCancel", "aerRetry", "aerMarkRead", "aerArchiveChat", "aerVoiceToken", "aerVoiceNote", "aerWellIndexSync", "aerFilesCleanup", "aerAnswerJob"]) assert.equal(loaded[name], undefined, name);
  assert.equal(typeof loaded.wpAerWell, "function");
});
