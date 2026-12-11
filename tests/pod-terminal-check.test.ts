import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const script = fileURLToPath(new URL("../scripts/pods/check-terminal.ts", import.meta.url));
const loader = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
const password = 'Local-test:pass"word\\with$characters';
const md5 = (value: string) => createHash("md5").update(value).digest("hex");

async function fixture(fault: "none" | "auth" | "redirect" | "status" | "xml-status" = "none") {
  const directory = await mkdtemp(path.join(tmpdir(), "namma-pod-check-"));
  const requests: { method: string | undefined; url: string | undefined }[] = [];
  let invalidDigest = false;
  const server = createServer((request, response) => {
    requests.push({ method: request.method, url: request.url });
    const authorization = request.headers.authorization;
    if (!authorization || fault === "auth") {
      response.writeHead(401, { "www-authenticate": 'Digest realm="pod-test", nonce="local-test-nonce", algorithm=MD5, qop="auth"' });
      response.end();
      return;
    }
    const fields = Object.fromEntries([...authorization.matchAll(/(\w+)=(?:"((?:\\.|[^"])*)"|([^,\s]+))/g)]
      .map(match => [match[1], (match[2] ?? match[3]).replace(/\\(.)/g, "$1")]));
    const expected = md5([
      md5(`localadmin:pod-test:${password}`), "local-test-nonce", fields.nc, fields.cnonce, "auth",
      md5(`GET:${request.url}`),
    ].join(":"));
    if (!authorization.startsWith("Digest ") || fields.username !== "localadmin" || fields.response !== expected || fields.uri !== request.url) {
      invalidDigest = true;
      response.writeHead(403); response.end(); return;
    }
    if (request.url === "/ISAPI/AccessControl/capabilities") {
      if (fault === "redirect") {
        response.writeHead(302, { location: "/must-not-follow" }); response.end(); return;
      }
      if (fault === "status") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ statusCode: 6, subStatusCode: "notSupport" })); return;
      }
      if (fault === "xml-status") {
        response.setHeader("content-type", "application/xml");
        response.end('<ResponseStatus xmlns="http://www.isapi.org/ver20/XMLSchema"><statusCode>4</statusCode><subStatusCode>invalidOperation</subStatusCode></ResponseStatus>'); return;
      }
    }
    const bodies: Record<string, string> = {
      "/ISAPI/System/deviceInfo": '<DeviceInfo xmlns="http://www.isapi.org/ver20/XMLSchema"><model>SIMULATED-TERMINAL</model><serialNumber>PRIVATE-TEST-SERIAL</serialNumber></DeviceInfo>',
      "/ISAPI/AccessControl/capabilities": '<AccessControl xmlns="http://www.isapi.org/ver20/XMLSchema"><isSupportUserInfo>true</isSupportUserInfo></AccessControl>',
      "/ISAPI/AccessControl/UserInfo/capabilities?format=json": JSON.stringify({ UserInfo: { password: { "@min": 4, "@max": 8 }, userVerifyMode: { "@opt": "card,employeeNoAndPw" } } }),
      "/ISAPI/System/time": '<Time xmlns="http://www.isapi.org/ver20/XMLSchema"><localTime>2026-10-07T09:00:00+05:30</localTime></Time>',
    };
    if (!request.url || !bodies[request.url]) { response.writeHead(404); response.end(); return; }
    response.end(bodies[request.url]);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    requests,
    run: async (overrides: Record<string, string> = {}) => {
      const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, ["--import", loader, script], {
          cwd: directory, timeout: 20000,
          env: { ...process.env, POD_TERMINAL_URL: origin, POD_TERMINAL_USERNAME: "localadmin", POD_TERMINAL_PASSWORD: password, ...overrides },
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "", stderr = "";
        child.stdout.on("data", data => { stdout += data; });
        child.stderr.on("data", data => { stderr += data; });
        child.on("error", reject);
        child.on("close", code => resolve({ code, stdout, stderr }));
      });
      assert.equal(invalidDigest, false, "curl authenticated with the exact configured password");
      assert.ok(requests.every(request => request.method === "GET"), "the probe never writes to the terminal");
      assert.ok(!result.stdout.includes(password) && !result.stderr.includes(password), "credentials are not logged");
      return result;
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test("the terminal check uses Digest GET requests and never claims hardware PIN verification", async t => {
  const device = await fixture(); t.after(device.close);
  const result = await device.run();
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.complete, true);
  assert.equal(output.checks.length, 4);
  assert.ok(!result.stdout.includes("PRIVATE-TEST-SERIAL"));
  const raw = await readFile(output.reportFile, "utf8");
  assert.ok(!raw.includes(password));
  const report = JSON.parse(raw);
  assert.equal(report.mode, "read_only");
  assert.equal(report.pinOnlyAccess, "not_verified");
  assert.equal(report.timedAccess, "not_verified");
  assert.match(report.checks[0].body, /SIMULATED-TERMINAL/);
  assert.equal((await stat(output.reportFile)).mode & 0o777, 0o600);
  assert.equal(new Set(device.requests.map(request => request.url)).size, 4);
});

test("rejected credentials stop further endpoint requests", async t => {
  const device = await fixture("auth"); t.after(device.close);
  const result = await device.run();
  assert.equal(result.code, 2, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.checks[0].httpStatus, 401);
  assert.ok(output.checks.slice(1).every((check: { result: string }) => check.result === "not_attempted"));
  assert.equal(new Set(device.requests.map(request => request.url)).size, 1);
});

test("a terminal redirect is reported without following it", async t => {
  const device = await fixture("redirect"); t.after(device.close);
  const result = await device.run();
  assert.equal(result.code, 2, result.stderr);
  assert.ok(!device.requests.some(request => request.url === "/must-not-follow"));
  assert.equal(JSON.parse(result.stdout).checks[1].httpStatus, 302);
});

for (const format of ["status", "xml-status"] as const) {
  test(`HTTP 200 with a ${format} ISAPI failure remains a failed read`, async t => {
    const device = await fixture(format); t.after(device.close);
    const result = await device.run();
    assert.equal(result.code, 2, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.checks[1].httpStatus, 200);
    assert.equal(output.checks[1].result, "isapi_error");
  });
}

test("credentials with control characters and URLs containing credentials fail before a request", async t => {
  const device = await fixture(); t.after(device.close);
  const invalidConfigurations: Record<string, string>[] = [
    { POD_TERMINAL_PASSWORD: "test\nrequest = POST" },
    { POD_TERMINAL_URL: "http://admin:secret@127.0.0.1" },
  ];
  for (const overrides of invalidConfigurations) {
    const result = await device.run(overrides);
    assert.equal(result.code, 1);
    assert.equal(device.requests.length, 0);
    assert.ok(!result.stderr.includes("secret"));
  }
});
