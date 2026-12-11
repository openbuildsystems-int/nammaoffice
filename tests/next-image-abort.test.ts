import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Socket } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fetchInternalImage } from "next/dist/server/image-optimizer";
import { serveStatic } from "next/dist/server/serve-static";
import ResponseCache, { type CachedRouteKind, type IncrementalResponseCacheEntry, type IncrementalResponseCache, type ResponseGenerator } from "next/dist/server/response-cache";
import type { RouteKind } from "next/dist/server/route-kind";

const file = resolve("public/images/elevate/hero-slide-2.jpg");
const original = readFileSync(file);

async function finishes<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Internal image request remained pending after client disconnected")), 1500);
    })]);
  } finally { clearTimeout(timer); }
}

async function fetchWithSocket(socket: Socket, abortDuringRead = false, method = "GET") {
  let aborted = false;
  const result = await fetchInternalImage("/images/elevate/hero-slide-2.jpg", { socket, method } as IncomingMessage, {} as ServerResponse, 50 * 1024 * 1024, async (req, res) => {
    // Protocol/address detection must still use the original request socket.
    assert.equal(req.socket, socket);
    assert.equal(req.method, method === "HEAD" ? "GET" : method);
    if (abortDuringRead) {
      const write = res.write.bind(res) as (chunk: Uint8Array) => boolean;
      res.write = ((chunk: Uint8Array) => {
        const accepted = write(chunk);
        if (!aborted) { aborted = true; socket.destroy(); }
        return accepted;
      }) as typeof res.write;
    }
    await serveStatic(req, res, file);
  });
  if (abortDuringRead) assert.equal(aborted, true, "Socket must close during the real file transfer");
  return result;
}

test("an already disconnected image requester does not leave its internal fetch pending", async () => {
  const socket = new Socket(); socket.destroy();
  const result = await finishes(fetchWithSocket(socket));
  assert.deepEqual(result.buffer, original);
  assert.equal(result.contentType, "image/jpeg");
});

test("a mid-transfer client abort preserves all original image bytes", async () => {
  const socket = new Socket();
  try {
    const result = await finishes(fetchWithSocket(socket, true));
    assert.deepEqual(result.buffer, original);
    assert.equal(socket.destroyed, true);
  } finally { socket.destroy(); }
});

test("HEAD image requests still read the complete source after disconnect", async () => {
  const socket = new Socket(); socket.destroy();
  const result = await finishes(fetchWithSocket(socket, false, "HEAD"));
  assert.deepEqual(result.buffer, original);
});

test("coalesced image cache requests and later visitors finish after the first requester aborts", async () => {
  const cache = new ResponseCache({ minimalMode: false, route: "image" });
  let stored: IncrementalResponseCacheEntry | null = null;
  const incrementalCache: IncrementalResponseCache = {
    async get() { return stored; },
    async set(_, value, context) { stored = { value, cacheControl: context.cacheControl, isStale: false }; },
  };
  const socket = new Socket();
  let generated = 0;
  const imageKind = "IMAGE" as CachedRouteKind.IMAGE;
  const generate: ResponseGenerator = async () => {
    generated++;
    const source = await fetchWithSocket(socket, true);
    return { value: { kind: imageKind, buffer: source.buffer, extension: "jpeg", etag: "fixture", upstreamEtag: "fixture" }, cacheControl: { revalidate: 60, expire: undefined } };
  };
  const context = { routeKind: "IMAGE" as RouteKind, incrementalCache };
  try {
    const [first, second] = await finishes(Promise.all([cache.get("aborted-image", generate, context), cache.get("aborted-image", generate, context)]));
    const later = await finishes(cache.get("aborted-image", generate, context));
    assert.equal(generated, 1);
    for (const result of [first, second, later]) {
      assert.equal(result?.value?.kind, imageKind);
      if (result?.value?.kind === imageKind) assert.deepEqual(result.value.buffer, original);
    }
  } finally { socket.destroy(); }
});
