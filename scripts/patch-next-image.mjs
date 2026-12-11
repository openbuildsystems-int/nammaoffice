import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Backport the response-only socket detachment from upstream PR #98168:
// https://github.com/vercel/next.js/commit/dcbfff7789b84f39388228e6dab11456c446e269
// A disconnected requester must not cancel the internal file read shared by
// every visitor requesting that optimized image. Keep req.socket intact for
// protocol/address detection. Remove this patch after upgrading to a release
// that includes the upstream fix and passing tests/next-image-abort.test.ts.
const require = createRequire(import.meta.url);
const root = dirname(require.resolve("next/package.json"));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (version !== "16.3.8") {
  throw new Error(`Next image patch requires reviewed Next 16.3.8; found ${version}. Recheck upstream PR #98168 before upgrading.`);
}

const targets = [
  ["dist/server/image-optimizer.js", "(0, _mockrequest.createRequestResponseMocks)"],
  ["dist/esm/server/image-optimizer.js", "createRequestResponseMocks"],
];
// Validate both distributions before writing either one. Exact context and
// version checks intentionally fail an install if Next's internals change.
const changes = targets.map(([relative, factory]) => {
  const file = join(root, relative);
  const source = readFileSync(file, "utf8");
  const original = `        const mocked = ${factory}({
            url: href,
            method,
            socket: _req.socket,
            maximumResponseBody
        });
        await handleRequest(mocked.req, mocked.res,`;
  const replacement = original.replace("        await handleRequest", `        // NammaOffice backport of Next #98168: detach only the internal response.
        mocked.res.socket = null;
        await handleRequest`);
  if (source.split(replacement).length === 2 && !source.includes(original)) return { file, source, changed: false };
  if (source.split(original).length !== 2 || source.includes("NammaOffice backport of Next #98168")) {
    throw new Error(`Next image patch context changed in ${relative}; refusing a partial or unreviewed patch.`);
  }
  return { file, source: source.replace(original, replacement), changed: true };
});
for (const change of changes) if (change.changed) writeFileSync(change.file, change.source);
console.log(`Next image abort fix: ${changes.some(change => change.changed) ? "applied" : "verified"} (16.3.8, CJS + ESM).`);
