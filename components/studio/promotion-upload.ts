"use client";
import type { Media } from "@/lib/studio/media";
import { request } from "@/lib/studio/client";

export function posterLabel(filename: string) {
  const label = filename.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  return /[\p{L}\p{N}]/u.test(label) ? label : "Homepage poster";
}

export function uploadPoster(file: File, signal: AbortSignal, onProgress: (value: number) => void): Promise<Media> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const xhr = new XMLHttpRequest();
    let settled = false;
    const finish = (media?: Media, error?: Error) => {
      if (settled) return;
      settled = true; signal.removeEventListener("abort", abort);
      if (error) reject(error); else resolve(media!);
    };
    const abort = () => { xhr.abort(); finish(undefined, new DOMException("Upload cancelled.", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    xhr.open("POST", "/api/studio/media"); xhr.timeout = 60000;
    xhr.upload.onprogress = event => { if (event.lengthComputable && !signal.aborted) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => {
      let data: Media & { error?: string };
      try { data = JSON.parse(xhr.responseText); } catch { finish(undefined, new Error("The server could not finish this upload. Please try again.")); return; }
      if (xhr.status === 401) window.dispatchEvent(new Event("studio-session-expired"));
      if (xhr.status >= 200 && xhr.status < 300 && data.id && data.status) finish(data);
      else finish(undefined, new Error(data.error || "The poster could not be uploaded. Please try again."));
    };
    xhr.onerror = () => finish(undefined, new Error("The connection was interrupted. Check your connection and try again."));
    xhr.ontimeout = () => finish(undefined, new Error("The upload took too long. Check your connection and try again."));
    xhr.onabort = () => finish(undefined, new DOMException("Upload cancelled.", "AbortError"));
    const form = new FormData(); form.set("file", file); form.set("purpose", "image"); form.set("options", JSON.stringify({ padding: 0, trim: false }));
    xhr.send(form);
  });
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function waitForPoster(initial: Media, signal: AbortSignal, onMedia: (media: Media) => void): Promise<Media> {
  let media = initial;
  const deadline = Date.now() + 90000;
  while (true) {
    signal.throwIfAborted();
    if (media.status === "ready") return media;
    if (media.status === "failed") throw new Error(media.error || "The image could not be prepared. Please try again.");
    if (!["queued", "processing"].includes(media.status)) throw new Error("This image is unavailable. Choose another poster.");
    if (Date.now() >= deadline) throw new Error("Your poster is still being prepared. Try again to check its progress.");
    await delay(1000, signal);
    media = await request<Media>(`/api/studio/media/${media.id}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
    onMedia(media);
  }
}
