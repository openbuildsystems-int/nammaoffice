"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { Link2, LoaderCircle, ShieldCheck, TriangleAlert } from "lucide-react";
import "./ActionDialog.css";

type CommonOptions = { title: string; description?: string; confirmLabel?: string; cancelLabel?: string; tone?: "danger" | "default" };
export type ConfirmOptions = CommonOptions & { onConfirm?: () => void | Promise<void> };
export type PromptOptions = CommonOptions & { label: string; defaultValue?: string; placeholder?: string; validate?: (value: string) => string | undefined; onConfirm?: (value: string) => void | Promise<void> };
type Confirmation = { kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void };
type Prompt = { kind: "prompt"; options: PromptOptions; resolve: (value: string | null) => void };
type Request = (Confirmation | Prompt) & { id: number; opener: HTMLElement | null };

/** Promise-based application dialogs. Render `dialog` once beside the calling UI. */
export function useActionDialog() {
  const active = useRef<Request | null>(null);
  const sequence = useRef(0);
  const [request, setRequest] = useState<Request | null>(null);
  useEffect(() => () => {
    const pending = active.current;
    active.current = null;
    if (pending?.kind === "confirm") pending.resolve(false);
    else pending?.resolve(null);
  }, []);
  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (active.current) return Promise.resolve(false);
    return new Promise(resolve => {
      const next: Request = { kind: "confirm", options, resolve, id: ++sequence.current, opener: document.activeElement instanceof HTMLElement ? document.activeElement : null };
      active.current = next; setRequest(next);
    });
  }, []);
  const prompt = useCallback((options: PromptOptions): Promise<string | null> => {
    if (active.current) return Promise.resolve(null);
    return new Promise(resolve => {
      const next: Request = { kind: "prompt", options, resolve, id: ++sequence.current, opener: document.activeElement instanceof HTMLElement ? document.activeElement : null };
      active.current = next; setRequest(next);
    });
  }, []);
  const settle = useCallback((current: Request, value: string | boolean | null) => {
    if (active.current !== current) return;
    active.current = null; setRequest(null);
    if (current.kind === "confirm") current.resolve(value === true);
    else current.resolve(typeof value === "string" ? value : null);
  }, []);
  return { confirm, prompt, dialog: request ? <ActionDialog key={request.id} request={request} onResolve={settle} /> : null };
}

function ActionDialog({ request, onResolve }: { request: Request; onResolve: (request: Request, value: string | boolean | null) => void }) {
  const [value, setValue] = useState(request.kind === "prompt" ? request.options.defaultValue ?? "" : "");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const [error, setError] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = useId();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const cancel = () => { if (!busyRef.current) onResolve(request, request.kind === "confirm" ? false : null); };
  async function accept() {
    if (busyRef.current) return;
    const next = value.trim();
    if (request.kind === "prompt") {
      const issue = request.options.validate?.(next);
      if (issue) { setError(issue); inputRef.current?.focus(); return; }
    }
    busyRef.current = true; setBusy(true); setError("");
    try {
      if (request.kind === "prompt") await request.options.onConfirm?.(next);
      else await request.options.onConfirm?.();
      if (alive.current) onResolve(request, request.kind === "confirm" ? true : next);
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : "This change could not be completed. Please try again.");
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const { options } = request;
  const Icon = request.kind === "prompt" ? Link2 : options.tone === "danger" ? TriangleAlert : ShieldCheck;
  return <Dialog.Root open onOpenChange={open => { if (!open) cancel(); }}><Dialog.Portal>
    <Dialog.Overlay className="action-dialog-overlay" />
    <Dialog.Content className="action-dialog-content" aria-busy={busy} onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (busyRef.current) event.preventDefault(); }} onOpenAutoFocus={event => { event.preventDefault(); (request.kind === "prompt" ? inputRef.current : cancelRef.current)?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); if (request.opener?.isConnected && !request.opener.hasAttribute("disabled")) request.opener.focus({ preventScroll: true }); }}>
      <div className="action-dialog-brand" aria-hidden="true">nammaoffice<span>.</span></div>
      <div className={`action-dialog-icon${options.tone === "danger" ? " danger" : ""}`}><Icon size={23} strokeWidth={1.6} aria-hidden="true" /></div>
      <Dialog.Title className="action-dialog-title">{options.title}</Dialog.Title>
      <Dialog.Description className="action-dialog-description">{options.description || "Review this change before continuing."}</Dialog.Description>
      <form onSubmit={event => { event.preventDefault(); void accept(); }}>
        {request.kind === "prompt" && <label className="action-dialog-field" htmlFor={inputId}>{request.options.label}<input ref={inputRef} id={inputId} type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder={request.options.placeholder} value={value} disabled={busy} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} onChange={event => { setValue(event.target.value); setError(""); }} /></label>}
        {error && <div id={errorId} className="action-dialog-error" role="alert">{error}</div>}
        {busy && <p className="action-dialog-progress" role="status">Applying your change. Please wait…</p>}
        <div className="action-dialog-actions"><button ref={cancelRef} type="button" className="action-dialog-button" disabled={busy} onClick={cancel}>{options.cancelLabel || "Cancel"}</button><button type="submit" className={`action-dialog-button primary${options.tone === "danger" ? " danger" : ""}`} disabled={busy}>{busy ? <LoaderCircle className="action-dialog-spinner" size={16} aria-hidden="true" /> : null}{busy ? "Working…" : options.confirmLabel || (request.kind === "prompt" ? "Save" : "Confirm")}</button></div>
      </form>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
