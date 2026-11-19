import assert from "node:assert/strict";
import test from "node:test";
import { phoneMatchKey, phonesMatch } from "./phone.js";

test("phone identity tolerates country code, trunk zero and formatting", () => {
  assert.equal(phoneMatchKey("+1 (500) 555-7777"), "5005557777");
  assert.equal(phoneMatchKey("15005557777"), "5005557777");
  assert.equal(phoneMatchKey("+55 11 99999-9999"), "1999999999");
  assert.equal(phoneMatchKey("5511999999999"), "1999999999");
  assert.equal(phoneMatchKey("11999999999"), "1999999999");
  assert.ok(phonesMatch("+1 500 555 7777", "5005557777"));
  assert.ok(phonesMatch("+55 (11) 99999-9999", "11999999999"));
  assert.ok(!phonesMatch("+1 500 555 7777", "5005558888"));
  assert.equal(phoneMatchKey("123"), null);
});
