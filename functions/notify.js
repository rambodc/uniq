// Who gets an email when a new Contact Form message arrives.
// Driven only by mini app access and each person's own toggle (Profile → Notifications), never by being a super admin:
// a user gets it when their account is active, they can open Contact Form, and users/{uid}.notifications.contactEmail is true.
// While nobody has opted in, the fixed CONTACT_NOTIFY_EMAIL list is used so no message is missed.
import { USER_TYPES, miniAppsFor } from "./miniApps.js";

export function canGetContactEmail(record) {
  return !!record && record.disabled !== true && USER_TYPES.includes(record.type) && typeof record.email === "string"
    && miniAppsFor(record.type, record.miniApps).includes("contact");
}

/** Emails of opted-in users who can open Contact Form, in a stable order. */
export function contactRecipients(records) {
  return [...new Set(records.filter((r) => canGetContactEmail(r) && r.notifications?.contactEmail === true).map((r) => r.email.toLowerCase()))].sort();
}

/** The list to send to: opted-in users, or the fallback list while there are none. */
export function resolveContactRecipients(records, fallback) {
  const opted = contactRecipients(records);
  return opted.length ? opted : fallback;
}
