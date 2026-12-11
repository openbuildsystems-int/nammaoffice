"use client";

import { useId, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";

export const MAX_NOTIFICATION_EMAILS = 20;
// Match the server's email format policy without shipping the schema library to this control.
const EMAIL_PATTERN = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
export type EmailTagValue = { emails: string[]; pending: string; error: string };

/** Commit valid addresses while keeping invalid or excess input available to fix. */
export function commitNotificationEmails(value: EmailTagValue): EmailTagValue {
  const emails = [...value.emails];
  const remaining: string[] = [];
  let error = "";
  for (const token of value.pending.split(/[\n\r,;]+/)) {
    const email = token.trim().toLowerCase();
    if (!email) continue;
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      remaining.push(email);
      error ||= `Check the email address: ${email}`;
    } else if (!emails.includes(email)) {
      if (emails.length >= MAX_NOTIFICATION_EMAILS) {
        remaining.push(email);
        error ||= `Add up to ${MAX_NOTIFICATION_EMAILS} notification emails.`;
      } else emails.push(email);
    }
  }
  return { emails, pending: remaining.join("; "), error };
}

export function EmailTagsInput({ value, onChange, disabled, deferBlurCommit }: {
  value: EmailTagValue; onChange: (value: EmailTagValue) => void; disabled: boolean; deferBlurCommit?: () => boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const helpId = `${id}-help`, errorId = `${id}-error`;

  function commit(pending = value.pending) {
    if (disabled) return;
    onChange(commitNotificationEmails({ ...value, pending }));
  }
  function remove(email: string) {
    if (disabled) return;
    const index = value.emails.indexOf(email);
    const next = value.emails.filter(item => item !== email);
    onChange({ ...value, emails: next, error: "" });
    // Keep keyboard focus in the tag group; the input is the fallback for an empty list.
    const neighbour = next[Math.min(index, next.length - 1)];
    if (neighbour) removeButtons.current.get(neighbour)?.focus();
    else input.current?.focus();
  }
  function inputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (["Enter", ",", ";"].includes(event.key)) {
      event.preventDefault(); commit();
    } else if ((event.key === "Backspace" && !value.pending || event.key === "ArrowLeft" && event.currentTarget.selectionStart === 0 && event.currentTarget.selectionEnd === 0) && value.emails.length) {
      event.preventDefault(); removeButtons.current.get(value.emails.at(-1)!)?.focus();
    }
  }
  function tagKey(event: KeyboardEvent<HTMLButtonElement>, email: string, index: number) {
    if (["Backspace", "Delete"].includes(event.key)) { event.preventDefault(); remove(email); }
    else if (event.key === "ArrowLeft" && index > 0) { event.preventDefault(); removeButtons.current.get(value.emails[index - 1])?.focus(); }
    else if (event.key === "ArrowRight") { event.preventDefault(); if (index + 1 < value.emails.length) removeButtons.current.get(value.emails[index + 1])?.focus(); else input.current?.focus(); }
    else if (event.key === "Home") { event.preventDefault(); removeButtons.current.get(value.emails[0])?.focus(); }
    else if (event.key === "End") { event.preventDefault(); input.current?.focus(); }
  }
  function paste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text");
    if (!text || disabled) return;
    event.preventDefault();
    const start = event.currentTarget.selectionStart ?? value.pending.length;
    const end = event.currentTarget.selectionEnd ?? start;
    commit(value.pending.slice(0, start) + text + value.pending.slice(end));
  }

  return <div className="module-email-field">
    <div className="module-email-label"><label htmlFor={id}>Additional notification emails</label><span>{value.emails.length} / {MAX_NOTIFICATION_EMAILS}</span></div>
    <div className={`module-email-editor${value.error ? " has-error" : ""}${disabled ? " is-disabled" : ""}`}>
      {value.emails.length > 0 && <ul className="module-email-tags" aria-label="Notification recipients">{value.emails.map((email, index) => <li key={email}>
        <span>{email}</span><button type="button" ref={node => { if (node) removeButtons.current.set(email, node); else removeButtons.current.delete(email); }} aria-label={`Remove ${email}`} disabled={disabled} onClick={() => remove(email)} onKeyDown={event => tagKey(event, email, index)}><X size={14} aria-hidden="true" /></button>
      </li>)}</ul>}
      <div className="module-email-entry"><input ref={input} id={id} type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} value={value.pending} disabled={disabled} placeholder="name@company.com" aria-invalid={value.error ? true : undefined} aria-describedby={`${helpId}${value.error ? ` ${errorId}` : ""}`} onChange={event => {
        const pending = event.target.value;
        onChange(/[\n\r,;]/.test(pending) ? commitNotificationEmails({ ...value, pending }) : { ...value, pending, error: "" });
      }} onKeyDown={inputKey} onPaste={paste} onBlur={event => {
        const next = event.relatedTarget;
        // Save commits the draft itself. Inserting a tag during pointerdown could
        // move its button before pointerup and swallow the intended click.
        if (deferBlurCommit?.() || next instanceof HTMLButtonElement && (next.type === "submit" || next.classList.contains("module-email-add"))) return;
        if (value.pending.trim()) commit();
      }} />
        <button type="button" className="module-email-add" aria-label="Add email" disabled={disabled || !value.pending.trim()} onClick={() => { commit(); input.current?.focus(); }}><Plus size={16} aria-hidden="true" /><span>Add</span></button>
      </div>
    </div>
    {value.error && <p id={errorId} className="module-email-error" role="alert">{value.error}</p>}
    <p id={helpId} className="module-email-help">Press Enter to add, or paste several emails at once.</p>
  </div>;
}
