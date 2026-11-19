import assert from "node:assert/strict";
import test from "node:test";
import { isPhoneFallbackName, quoIdentityFromContact } from "./quo-contact.js";

test("Quo v1 defaultFields use actual name and all values, not phone/email labels", () => {
  const contact = quoIdentityFromContact({ id: "quo-contact", externalId: "jobber-123", source: "jobber", defaultFields: {
    phoneNumbers: [{ name: "mobile", value: "+15005550007", id: "phone-field-id" }, { name: "office", value: "+15005550008" }],
    emails: [{ name: "work", value: "Client@Example.test" }], firstName: " Amelia ", lastName: "Ng",
  } });
  assert.equal(contact.displayName, "Amelia Ng");
  assert.equal(contact.externalId, "quo-contact");
  assert.deepEqual(contact.phones, ["+15005550007", "+15005550008"]);
  assert.equal(contact.email, "client@example.test");
});

test("unnamed Quo contacts fall back to a phone, never a field label", () => {
  const contact = quoIdentityFromContact({ id: "unnamed", defaultFields: { firstName: null, lastName: null, phoneNumbers: [{ name: "home", value: null }, { name: "mobile", value: "+15005550007" }], emails: [{ name: "work", value: null }] } });
  assert.equal(contact.displayName, "+15005550007"); assert.equal(contact.name, undefined);
  assert.equal(quoIdentityFromContact({ id: "empty", defaultFields: { phoneNumbers: [{ name: "mobile", value: null }] } }).displayName, undefined);
});

test("flat legacy contacts remain readable and fallback detection preserves real names", () => {
  assert.equal(quoIdentityFromContact({ id: "legacy", name: "Amelia Ng", phoneNumbers: [{ name: "mobile", value: "+15005550007" }] }).displayName, "Amelia Ng");
  assert.equal(isPhoneFallbackName("Cliente +1 (500) 555-0007", "+15005550007"), true);
  assert.equal(isPhoneFallbackName("Cliente Amelia", "+15005550007"), false);
  assert.equal(isPhoneFallbackName("Amelia 15005550007", "+15005550007"), false);
  assert.equal(isPhoneFallbackName("New Call [+15005550007]", "+15005550007"), true);
  const technical = quoIdentityFromContact({ id: "new-call", name: "New Call [+15005550007]", phone: "+15005550007" });
  assert.equal(technical.name, undefined);
  assert.equal(technical.displayName, "+15005550007");
});
