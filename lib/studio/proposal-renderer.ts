import { spawn } from "node:child_process";
import path from "node:path";
import { StudioError } from "./access";

/** Fixed executable/script, JSON over stdin; proposal data is never shell code. */
export function proposalPython<T>(body: Record<string, unknown>): Promise<T> {
  const executable = process.env.CMS_PROPOSAL_PYTHON || "python3";
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [path.resolve("services/proposal-renderer/cli.py")], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, LANG: "C.UTF-8", PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1", XDG_CACHE_HOME: "/tmp/nammaoffice-proposals", DYLD_FALLBACK_LIBRARY_PATH: process.env.DYLD_FALLBACK_LIBRARY_PATH },
    });
    const chunks: Buffer[] = []; let size = 0, stopped = false;
    const stop = () => { stopped = true; child.kill("SIGKILL"); };
    const timer = setTimeout(stop, 45000);
    child.stdout.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 24 * 1024 * 1024) stop(); else chunks.push(chunk); });
    child.stderr.resume();
    child.stdin.on("error", () => { /* Exit handler supplies a safe error. */ });
    child.on("error", () => { clearTimeout(timer); reject(new StudioError("The proposal renderer is unavailable. Contact an administrator.", 503)); });
    child.on("close", code => {
      clearTimeout(timer);
      if (stopped || code !== 0) return reject(new StudioError("The proposal could not be rendered. Please try again.", 503));
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (result.error) return reject(new StudioError(result.error === "validation" ? result.message : "The proposal could not be rendered. Check the settings and try again.", result.error === "validation" ? 422 : 503, result.error === "validation" ? result.fieldErrors : undefined));
        resolve(result.data as T);
      } catch { reject(new StudioError("The proposal renderer returned an invalid response.", 503)); }
    });
    child.stdin.end(JSON.stringify(body));
  });
}
