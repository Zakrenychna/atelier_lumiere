import test from "node:test";
import assert from "node:assert/strict";
process.env.SESSION_SECRET =
  "test-secret-value-that-is-more-than-thirty-two-characters";
const security = await import("../src/security.js");
function response() {
  return {
    code: 200,
    status(n) {
      this.code = n;
      return this;
    },
    json(value) {
      this.value = value;
      return this;
    },
  };
}
test("CSRF token is accepted while fresh and rejects missing or altered tokens", () => {
  const token = security.issueCsrf();
  let called = false;
  security.requireCsrf({ get: () => token }, response(), () => {
    called = true;
  });
  assert.equal(called, true);
  const r = response();
  security.requireCsrf({ get: () => `${token}x` }, r, () => {});
  assert.equal(r.code, 403);
  const missing = response();
  security.requireCsrf({ get: () => "" }, missing, () => {});
  assert.equal(missing.code, 403);
});
test("session digests are stable and do not expose their input", () => {
  const raw = "opaque-session-secret";
  assert.equal(security.digest(raw), security.digest(raw));
  assert.notEqual(security.digest(raw), raw);
  assert.equal(security.digest(raw).length, 64);
});
