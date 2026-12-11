import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DOMParser } from "@xmldom/xmldom";

// Discovery only. Do not add user creation, configuration writes or door commands.
const endpoints = [
  "/ISAPI/System/deviceInfo",
  "/ISAPI/AccessControl/capabilities",
  "/ISAPI/AccessControl/UserInfo/capabilities?format=json",
  "/ISAPI/System/time",
] as const;

type Check = {
  endpoint: string;
  httpStatus: number | null;
  result: "received" | "http_error" | "isapi_error" | "unexpected_body" | "transport_error" | "not_attempted";
  body: string;
};

const help = `Read the Hikvision terminal's capabilities without changing it.

Required environment variables (not loaded automatically from .env files):
  POD_TERMINAL_URL       Device origin, e.g. https://192.168.1.50
  POD_TERMINAL_USERNAME  Device account with permission to read capabilities
  POD_TERMINAL_PASSWORD  Device account password

Run on the terminal's LAN or a connected private network:
  node --import tsx scripts/pods/check-terminal.ts

Requires curl with HTTP Digest support. HTTPS certificate verification stays on.
Raw responses are saved privately under .local/pod-terminal-checks/.
Exit 0 means all four reads returned data, not that PIN access is supported.
Exit 2 means an incomplete/failed read; exit 1 means a local/configuration error.
`;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} locally before running the check.`);
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new Error(`${name} must not contain control characters.`);
  return value;
}

// curl configuration is a separate format from shell quoting. Credentials go
// over stdin, never in shell code, command arguments, stdout or the report.
function configString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function inspectBody(body: string): Check["result"] {
  try {
    const trimmed = body.trim();
    let status: unknown;
    if (trimmed.startsWith("{")) {
      const data = JSON.parse(trimmed);
      status = data.ResponseStatus?.statusCode ?? data.statusCode;
    } else if (trimmed.startsWith("<") && !/<!DOCTYPE/i.test(trimmed)) {
      const document = new DOMParser({ onError: () => { throw new Error("Invalid XML"); } })
        .parseFromString(trimmed, "application/xml");
      const root = document.documentElement;
      if (!root || (root.localName ?? root.nodeName).toLowerCase() === "html") return "unexpected_body";
      if (root.localName === "ResponseStatus") {
        status = root.getElementsByTagNameNS("*", "statusCode").item(0)?.textContent;
        if (status === undefined || status === null) return "unexpected_body";
      }
    } else {
      return "unexpected_body";
    }
    // ISAPI can report failure in the body even when HTTP status is 200.
    if (status !== undefined && String(status).trim() !== "1") return "isapi_error";
    return "received";
  } catch {
    return "unexpected_body";
  }
}

function readEndpoint(origin: string, username: string, password: string, endpoint: string): Promise<Check> {
  return new Promise(resolve => {
    const args = [
      "--disable", "--silent", "--show-error", "--digest", "--noproxy", "*",
      "--proto", "=http,https", "--connect-timeout", "5", "--max-time", "12",
      "--max-filesize", "2097152", "--request", "GET",
      "--write-out", "\n%{http_code}", "--config", "-",
    ];
    // No --location: a redirect must not send the device login elsewhere.
    const child = spawn("curl", args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, LANG: "C" },
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let stopped = false;
    let settled = false;
    const finish = (check: Check) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(check);
    };
    const stop = () => { stopped = true; child.kill("SIGKILL"); };
    const timer = setTimeout(stop, 15000);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 2097184) stop();
      else chunks.push(chunk);
    });
    child.stderr.resume();
    child.stdin.on("error", () => { /* The exit handler records the failure. */ });
    child.on("error", () => finish({ endpoint, httpStatus: null, result: "transport_error", body: "" }));
    child.on("close", code => {
      if (stopped || code !== 0) {
        finish({ endpoint, httpStatus: null, result: "transport_error", body: "" });
        return;
      }
      const output = Buffer.concat(chunks).toString("utf8");
      const separator = output.lastIndexOf("\n");
      const httpStatus = Number(output.slice(separator + 1));
      const body = output.slice(0, separator);
      if (!Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599) {
        finish({ endpoint, httpStatus: null, result: "transport_error", body: "" });
        return;
      }
      const result = httpStatus >= 200 && httpStatus < 300 ? inspectBody(body) : "http_error";
      finish({ endpoint, httpStatus, result, body });
    });
    child.stdin.end([
      `url = ${configString(origin + endpoint)}`,
      `user = ${configString(username + ":" + password)}`,
      'header = "Accept: application/json, application/xml"',
      "",
    ].join("\n"));
  });
}

async function main() {
  if (process.argv.includes("--help")) { console.log(help); return; }
  if (process.argv.length > 2) throw new Error("Only --help is supported; configure the device using environment variables.");
  let url: URL;
  try { url = new URL(required("POD_TERMINAL_URL")); }
  catch { throw new Error("Set POD_TERMINAL_URL to the device's HTTP or HTTPS origin."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("POD_TERMINAL_URL must contain only the HTTP(S) scheme, device host and optional port.");
  }
  const username = required("POD_TERMINAL_USERNAME");
  const password = required("POD_TERMINAL_PASSWORD");
  if (username.includes(":")) throw new Error("POD_TERMINAL_USERNAME must not contain a colon.");

  const directory = path.resolve(".local/pod-terminal-checks");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const checks: Check[] = [];
  let stop = false;
  for (const endpoint of endpoints) {
    const check: Check = stop
      ? { endpoint, httpStatus: null, result: "not_attempted", body: "" }
      : await readEndpoint(url.origin, username, password, endpoint);
    checks.push(check);
    // Do not repeat rejected credentials or repeatedly hit an unreachable unit.
    if (check.httpStatus === 401 || check.httpStatus === 403 || check.result === "transport_error") stop = true;
  }
  const complete = checks.every(check => check.result === "received");
  const reportFile = path.join(directory, `${Date.now()}-${randomUUID()}.json`);
  const report = {
    checkedAt: new Date().toISOString(),
    deviceOrigin: url.origin,
    mode: "read_only",
    pinOnlyAccess: "not_verified",
    timedAccess: "not_verified",
    checks,
    nextStep: "Review the capability responses, then test a temporary PIN on the actual terminal before, during and after its validity window.",
  };
  await writeFile(reportFile, JSON.stringify(report, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  console.log(JSON.stringify({
    reportFile,
    complete,
    checks: checks.map(({ endpoint, httpStatus, result }) => ({ endpoint, httpStatus, result })),
    message: complete
      ? "Capability data collected. PIN-only entry and timed access still require a physical device test."
      : "Some reads failed. Review the local report and check credentials, connectivity, HTTPS trust and endpoint support. PIN support remains unverified.",
  }, null, 2));
  if (!complete) process.exitCode = 2;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Terminal check failed.");
  process.exitCode = 1;
});
