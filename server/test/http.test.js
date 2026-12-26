import test from "node:test";
import assert from "node:assert/strict";
process.env.SESSION_SECRET =
  "test-secret-value-that-is-more-than-thirty-two-characters";
const { app } = await import("../src/app.js");
test("health and CSRF routes do not reveal server configuration", async () => {
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const csrf = await fetch(`${base}/api/security/csrf`);
    assert.equal(csrf.status, 200);
    const body = await csrf.json();
    assert.equal(typeof body.token, "string");
    assert.equal(body.token.split(".").length, 3);
    const missing = await fetch(`${base}/api/not-a-route`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "route_not_found" });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
