"use client";
/* eslint-disable @next/next/no-img-element -- Poster previews use private CMS images and local file URLs. */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ImagePlus, Upload } from "lucide-react";
import type { EntryData } from "@/lib/studio/validation";
import type { Media } from "@/lib/studio/media";
import { request } from "@/lib/studio/client";
import { posterLabel, uploadPoster, waitForPoster } from "./promotion-upload";
import "./PromotionFields.css";

type Props = {
  data: EntryData;
  onChange: <K extends keyof EntryData>(key: K, value: EntryData[K]) => void;
  onChoose: (slot: "cover" | "mobile") => void;
  canManageMedia?: boolean;
  disabled?: boolean;
  onPosterReady?: (media: Media, label: string) => void;
  onBusyChange?: (busy: boolean) => void;
};
type Attempt = { file: File; media?: Media };

export function PromotionFields({ data, onChange, onChoose, canManageMedia = false, disabled = false, onPosterReady, onBusyChange }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const busyCallback = useRef(onBusyChange);
  const [file, setFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState("");
  const [stage, setStage] = useState<"uploading" | "processing" | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState<Attempt | null>(null);
  const busy = stage !== null;
  const locked = disabled || busy;
  const preview = localPreview || (data.coverMediaId ? `/media/${data.coverMediaId}/display` : "");

  useEffect(() => { busyCallback.current = onBusyChange; }, [onBusyChange]);
  useEffect(() => () => { active.current?.abort(); active.current = null; busyCallback.current?.(false); }, []);
  useEffect(() => {
    if (!file) { setLocalPreview(""); return; }
    const url = URL.createObjectURL(file);
    setLocalPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function startUpload(next: File, previous?: Media) {
    if (active.current || disabled || !canManageMedia) return;
    setError(""); setNotice(""); setRetry(null);
    if (!next.size || next.size > 10 * 1024 * 1024) { setError("Choose an image up to 10 MB."); return; }
    if (next.type ? !["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(next.type) : !/\.(png|jpe?g|webp|svg)$/i.test(next.name)) {
      setError("Choose a PNG, JPG, WebP or plain SVG image."); return;
    }
    const controller = new AbortController();
    active.current = controller;
    setFile(next); setProgress(0); setStage(previous ? "processing" : "uploading"); busyCallback.current?.(true);
    let media = previous;
    try {
      if (!media) media = await uploadPoster(next, controller.signal, value => { if (!controller.signal.aborted) setProgress(value); });
      if (media.status === "failed") {
        media = await request<Media>(`/api/studio/media/${media.id}`, {
          method: "PATCH", body: JSON.stringify({ action: "retry", version: media.version }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
      }
      if (controller.signal.aborted) return;
      setStage("processing");
      const ready = await waitForPoster(media, controller.signal, value => { media = value; });
      if (active.current !== controller || controller.signal.aborted) return;
      const label = posterLabel(next.name);
      if (onPosterReady) onPosterReady(ready, label);
      else {
        onChange("coverMediaId", ready.id); onChange("mobileMediaId", "");
        onChange("title", label); onChange("coverAlt", label);
        onChange("imageOnly", true); onChange("posterFrame", "auto"); onChange("posterFit", "contain");
        onChange("posterPositionX", 50); onChange("posterPositionY", 50);
      }
      setFile(null); setNotice("Upload complete.");
    } catch (cause) {
      if (active.current !== controller || controller.signal.aborted) return;
      setFile(null);
      setError(cause instanceof Error && cause.name === "TimeoutError" ? "Preparing the poster took too long. Try again to check its progress." : cause instanceof TypeError ? "Could not check your poster. Check your connection and try again." : cause instanceof Error ? cause.message : "The poster could not be uploaded. Please try again.");
      setRetry({ file: next, media });
    } finally {
      if (active.current === controller) { active.current = null; setStage(null); busyCallback.current?.(false); }
    }
  }

  function cancelUpload() {
    const controller = active.current;
    active.current = null; controller?.abort();
    setStage(null); setFile(null); setRetry(null); setError(""); setNotice("Poster selection cancelled."); busyCallback.current?.(false);
  }

  function chooseExisting() {
    if (locked) return;
    setFile(null); setRetry(null); setError(""); setNotice(""); onChoose("cover");
  }

  return <section className="promotion-poster" aria-label="Poster artwork">
    <div className="promotion-poster-heading"><h2>Poster image</h2><p>Full poster shown on every screen.</p></div>
    {preview ? <figure className="promotion-poster-preview">
      <img src={preview} alt={file ? posterLabel(file.name) : data.coverAlt || data.title || "Promotion poster"} />
    </figure> : <div className="promotion-poster-empty"><ImagePlus size={32} strokeWidth={1.4} aria-hidden="true" /><h3>Add your poster</h3><p>Upload your artwork and publish it to the homepage.</p></div>}
    <div className="promotion-poster-actions">
      {canManageMedia && <><input ref={fileInput} className="promotion-poster-file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Poster image file" disabled={locked} onChange={event => { const next = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (next) void startUpload(next); }} /><button type="button" className={`studio-button${data.coverMediaId ? "" : " primary"}`} disabled={locked} onClick={() => fileInput.current?.click()}><Upload size={16} aria-hidden="true" />{data.coverMediaId || file ? "Replace image" : "Upload poster"}</button></>}
      <button type="button" className={`studio-button${canManageMedia ? " promotion-library-button" : " primary"}`} disabled={locked} onClick={chooseExisting}>Choose from media library</button>
    </div>
    <p className="promotion-poster-hint">{canManageMedia ? "PNG, JPG, WebP or plain SVG · up to 10 MB" : "Choose an uploaded image. Ask someone with media access to add new artwork."}</p>
    {busy && <div className="promotion-poster-progress"><div role="status"><strong>{stage === "uploading" ? `Uploading poster… ${progress}%` : "Preparing your poster…"}</strong><p>{stage === "uploading" ? "Your image will appear here when it is ready." : "Keep this page open for a moment."}</p></div><progress aria-label="Poster upload progress" max={100} value={stage === "uploading" ? progress : undefined} /><button type="button" className="studio-button small" onClick={cancelUpload}>Cancel upload</button></div>}
    {error && <div className="promotion-upload-error" role="alert"><p>{error}</p>{retry && <button type="button" className="studio-button small" disabled={disabled} onClick={() => void startUpload(retry.file, retry.media)}>Try again</button>}</div>}
    {notice && !busy && <p className="promotion-poster-notice" role="status">{notice}</p>}
    <details className="promotion-poster-details"><summary>Optional details<ChevronDown size={16} aria-hidden="true" /></summary><div>
      <label className="studio-field">Poster description<textarea value={data.coverAlt} maxLength={250} disabled={locked} onChange={event => onChange("coverAlt", event.target.value)} /><small>Describe the artwork for people using a screen reader.</small></label>
      <label className="studio-field">Poster link<input type="url" value={data.ctaUrl} placeholder="https://…" disabled={locked} onChange={event => onChange("ctaUrl", event.target.value)} /><small>Optional. Make the poster open a website when selected.</small></label>
    </div></details>
  </section>;
}
