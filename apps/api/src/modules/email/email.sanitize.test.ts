import assert from "node:assert/strict";
import test from "node:test";

import { emailTemplateHasUnsubscribe, sanitizeEmailHtml } from "./email.sanitize.js";

test("email HTML sanitizer removes executable content and keeps template markup", () => {
  const result = sanitizeEmailHtml("<p>Hi {{contact.firstName}}</p><script>alert(1)</script><img src=x onerror=alert(2)><a href=\"javascript:alert(3)\">bad</a><a href=\"https://example.test\">ok</a>{{unsubscribeUrl}}");
  assert.ok(result);
  assert.ok(!result.includes("<script"));
  assert.ok(!result.includes("onerror"));
  assert.ok(!result.includes("javascript:"));
  assert.ok(result.includes("<p>Hi {{contact.firstName}}</p>"));
  assert.ok(result.includes("https://example.test"));
  assert.ok(result.includes("{{unsubscribeUrl}}"));
});

test("email template unsubscribe detection accepts the supported placeholder", () => {
  assert.equal(emailTemplateHasUnsubscribe("<a href=\"{{unsubscribeUrl}}\">Unsubscribe</a>"), true);
  assert.equal(emailTemplateHasUnsubscribe("<p>No link here</p>"), false);
});
