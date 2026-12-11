import test from "node:test";
import assert from "node:assert/strict";
import { authenticationJSON, authenticationPost } from "../lib/studio/auth-response";
import { StudioError } from "../lib/studio/access";

const request = (body = "{}", headers: HeadersInit = {}) => new Request("http://127.0.0.1/api/auth/sign-in/email", { method: "POST", headers, body });

test("oversized authentication bodies preserve 413 with messages readable by both clients", async () => {
  let calls = 0;
  const handler = async () => { calls++; return new Response(); };
  for (const input of [request("a".repeat(32 * 1024 + 1)), request("{}", { "content-length": String(32 * 1024 + 1) })]) {
    const result = await authenticationPost(input, handler);
    assert.equal(result.status, 413);
    const body = await result.json();
    assert.equal(body.code, "REQUEST_TOO_LARGE");
    assert.match(body.message, /too large.*Reload/);
    assert.equal(body.error, body.message);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(calls, 0);
});

test("malformed social/reset JSON is rejected before account lookup or handler execution", async () => {
  let handled = 0;
  for (const body of ["{", "", "null", "[]", "false", "42", '"private-token"']) {
    const result = await authenticationPost(request(body), async bytes => {
      authenticationJSON(bytes);
      handled++;
      return new Response();
    });
    assert.equal(result.status, 400);
    const data = await result.json();
    assert.equal(data.code, "INVALID_AUTHENTICATION_REQUEST");
    assert.equal(data.error, data.message);
    assert.match(data.message, /could not be read.*Reload/);
    assert.doesNotMatch(JSON.stringify(data), /private-token|JSON|Unexpected token/);
  }
  assert.equal(handled, 0);
  assert.deepEqual(authenticationJSON(Buffer.from('{"token":"example","newPassword":"test-only"}')), { token: "example", newPassword: "test-only" });
});

test("genuine handler responses preserve every status, header, cookie and payload", async () => {
  for (const status of [200, 400, 401, 403, 429, 500]) {
    const original = Response.json({ code: "HANDLER_CODE", message: "Handler message" }, { status, headers: { "set-cookie": "session=fixture; HttpOnly", "retry-after": "900" } });
    const result = await authenticationPost(request(), async bytes => {
      assert.equal(bytes.toString(), "{}");
      return original;
    });
    assert.equal(result, original);
    assert.equal(result.status, status);
    assert.equal(result.headers.get("set-cookie"), "session=fixture; HttpOnly");
    assert.equal(result.headers.get("retry-after"), "900");
    assert.deepEqual(await result.json(), { code: "HANDLER_CODE", message: "Handler message" });
  }
});

test("expected application refusals retain their status and recovery message", async () => {
  const result = await authenticationPost(request(), async () => { throw new StudioError("Please sign in again.", 401); });
  assert.equal(result.status, 401);
  assert.deepEqual(await result.json(), { code: "INVALID_AUTHENTICATION_REQUEST", message: "Please sign in again.", error: "Please sign in again." });
});

test("unexpected authentication failures stay private 500s, including server SyntaxErrors", async context => {
  const log = context.mock.method(console, "error", () => {});
  for (const error of [new Error("password=PRIVATE token=SECRET query=DATABASE"), new SyntaxError("PRIVATE database JSON"), null]) {
    const result = await authenticationPost(request('{"password":"PRIVATE"}'), async () => { throw error; });
    assert.equal(result.status, 500);
    const data = await result.json();
    assert.equal(data.code, "AUTHENTICATION_UNAVAILABLE");
    assert.equal(data.error, data.message);
    assert.match(data.message, /temporarily unavailable/);
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE|SECRET|DATABASE|SyntaxError/);
  }
  assert.equal(log.mock.callCount(), 3);
  assert.deepEqual(log.mock.calls.map(call => call.arguments), Array(3).fill(["Authentication request failed unexpectedly."]));
});
