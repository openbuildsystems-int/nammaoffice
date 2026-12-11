"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, Mail, Search, Users } from "lucide-react";
import { request } from "@/lib/studio/client";
import { moduleLabels, modules, roleLabels, type Module, type Role } from "@/lib/studio/permissions";
import { useActionDialog } from "@/components/ui/ActionDialog";
import { EmailTagsInput, commitNotificationEmails, type EmailTagValue } from "./EmailTagsInput";
import "./ModuleHeads.css";

type HeadUser = { id: string; name: string; email: string; role?: Role };
export type ModuleHeadsConfig = {
  module: Module; revision: number; head_user_ids: string[]; additional_emails: string[];
  eligible_users: HeadUser[]; heads: HeadUser[]; can_manage: boolean;
};
function initials(person: HeadUser) { return (person.name.trim() || person.email).split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase(); }

export function ModuleHeads({ initialModule = "proposals", showModuleSelector = true }: { initialModule?: Module; showModuleSelector?: boolean }) {
  const [module, setModule] = useState(initialModule);
  const [dirty, setDirty] = useState(false), [saving, setSaving] = useState(false);
  const { confirm, dialog } = useActionDialog();
  const selectId = useId();
  async function choose(next: Module) {
    if (saving || next === module) return;
    if (dirty && !await confirm({ title: "Discard unsaved changes?", description: "Your changes to this module’s reviewers and notification emails have not been saved.", confirmLabel: "Discard changes", tone: "danger" })) return;
    setDirty(false); setModule(next);
  }
  return <section className="module-heads" aria-label="Module heads and notifications">{dialog}
    <header className="module-heads-heading"><div><h2>Module heads & notifications</h2><p>Assign module heads and manage notification copies.</p></div>{showModuleSelector && <div className="module-heads-selector"><label htmlFor={selectId}>Module</label><select id={selectId} value={module} disabled={saving} onChange={event => void choose(event.target.value as Module)}>{modules.filter(item => item !== "reimbursements" && item !== "ai_review").map(item => <option key={item} value={item}>{moduleLabels[item]}</option>)}</select></div>}</header>
    <ModuleHeadEditor key={module} module={module} onDirtyChange={setDirty} onSavingChange={setSaving} />
  </section>;
}

function ModuleHeadEditor({ module, onDirtyChange, onSavingChange }: { module: Module; onDirtyChange: (dirty: boolean) => void; onSavingChange: (saving: boolean) => void }) {
  const [data, setData] = useState<ModuleHeadsConfig | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [emails, setEmails] = useState<EmailTagValue>({ emails: [], pending: "", error: "" });
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const submitPointer = useRef(false);
  const apply = useCallback((next: ModuleHeadsConfig) => {
    setData(next); setIds(next.head_user_ids); onDirtyChange(false);
    setEmails({ emails: [...new Set(next.additional_emails.map(email => email.trim().toLowerCase()))], pending: "", error: "" });
  }, [onDirtyChange]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    request<ModuleHeadsConfig>(`/api/studio/module-heads/${module}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) }).then(next => { if (!controller.signal.aborted) apply(next); }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load module heads."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [module, attempt, apply]);
  function isDirty(nextIds: string[], nextEmails: EmailTagValue) {
    return !!data && (Boolean(nextEmails.pending.trim()) || nextIds.length !== data.head_user_ids.length || nextIds.some(id => !data.head_user_ids.includes(id)) || nextEmails.emails.length !== data.additional_emails.length || nextEmails.emails.some(email => !data.additional_emails.includes(email)));
  }
  const dirty = isDirty(ids, emails);
  function updateEmails(next: EmailTagValue) { setNotice(""); setEmails(next); onDirtyChange(isDirty(ids, next)); }
  function updateHeads(next: string[]) { setNotice(""); setIds(next); onDirtyChange(isDirty(next, emails)); }
  const available = data?.eligible_users ?? [];
  const all = [...available, ...(data?.heads ?? []).filter(head => !available.some(person => person.id === head.id))];
  // Keep the rows stable during editing; saved selections lead the next loaded view.
  all.sort((a, b) => Number(data?.head_user_ids.includes(b.id)) - Number(data?.head_user_ids.includes(a.id)) || (a.name || a.email).localeCompare(b.name || b.email));
  const visible = all.filter(person => `${person.name} ${person.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  function captureSubmitIntent(event: React.SyntheticEvent) {
    // Include compatibility mouse events after touch pointerup, when some browsers focus.
    const target = event.target instanceof Element ? event.target.closest("button") : null;
    submitPointer.current = target instanceof HTMLButtonElement && target.type === "submit";
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!data || !data.can_manage || lock.current || !dirty) return;
    const committed = commitNotificationEmails(emails);
    setEmails(committed); onDirtyChange(isDirty(ids, committed));
    if (committed.error) return;
    lock.current = true; setSaving(true); onSavingChange(true); setError(""); setNotice("");
    try {
      const next = await request<ModuleHeadsConfig>(`/api/studio/module-heads/${module}`, { method: "PUT", body: JSON.stringify({ revision: data.revision, head_user_ids: ids, additional_emails: committed.emails }) });
      apply(next); setNotice("Module heads and notification emails saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "These settings could not be saved. Try again."); }
    finally { lock.current = false; setSaving(false); onSavingChange(false); }
  }
  if (loading) return <div className="module-heads-loading" role="status"><span className="module-heads-loading-line" /><span className="module-heads-loading-line" /><span>Loading module heads…</span></div>;
  if (!data) return <div className="studio-alert" role="alert"><p>{error || "Module heads are unavailable."}</p><button type="button" className="studio-button small" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>;
  return <form onSubmit={save} className="module-heads-form" aria-busy={saving} noValidate onPointerDownCapture={captureSubmitIntent} onMouseDownCapture={captureSubmitIntent} onClickCapture={() => { submitPointer.current = false; }} onPointerCancel={() => { submitPointer.current = false; }}>
    {error && <div className="studio-alert" role="alert">{error}</div>}
    <fieldset disabled={saving || !data.can_manage} className="module-heads-fields"><legend className="sr-only">Reviewers and emails for {moduleLabels[module]}</legend>
      <section className="module-heads-people"><div className="module-heads-section-title"><span className="module-heads-panel-icon"><Users size={18} aria-hidden="true" /></span><h3>Module heads</h3><span className="module-heads-count">{ids.length} selected</span></div>
        <p className="module-heads-intro">{module === "proposals" ? "Assign heads to review employee proposals. Admins and super admins can also review proposals they create or regenerate. Employees need another reviewer." : "Heads are recorded for this section; existing publishing permissions stay the same."}</p>
        <div className="module-heads-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search eligible staff" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search team members" /></div>
        <div className="module-heads-options">{visible.length ? visible.map(person => {
          const eligible = available.some(item => item.id === person.id), checked = ids.includes(person.id);
          return <label key={person.id} className={`module-heads-person${checked ? " is-selected" : ""}`}><span className="module-heads-avatar" aria-hidden="true">{initials(person)}</span><span className="module-heads-person-info"><span className="module-heads-person-name"><strong>{person.name || person.email}</strong>{person.role && <span className="module-heads-role">{roleLabels[person.role]}</span>}</span><small>{person.email}</small>{!eligible && <em>No longer eligible. Remove this assignment.</em>}</span><input type="checkbox" checked={checked} disabled={saving || !data.can_manage || !eligible && !checked} aria-label={`Module head: ${person.name || person.email} (${person.email})`} onChange={event => updateHeads(event.target.checked ? [...ids, person.id] : ids.filter(id => id !== person.id))} /></label>;
        }) : <p className="module-heads-empty">{query ? "No matching team members." : "No eligible team members. Activate an account and grant it access to this module first."}</p>}</div>
        <p className="module-heads-help">Active accounts with module access.{module === "proposals" && !ids.length ? " Assign a head before employees submit proposals. Administrators can review their own proposals without a head assignment." : ""}</p>
      </section>
      <section className="module-heads-emails"><div className="module-heads-section-title"><span className="module-heads-panel-icon"><Mail size={18} aria-hidden="true" /></span><h3>Notification recipients</h3></div><p className="module-heads-intro">{module === "proposals" ? "Send a copy to other people. These emails do not grant approval access." : "Save contacts for this module. Approval emails currently apply to proposals."}</p>
        <EmailTagsInput value={emails} onChange={updateEmails} disabled={saving || !data.can_manage} deferBlurCommit={() => submitPointer.current} />
        <div className="module-heads-notification-note"><Check size={15} aria-hidden="true" /><p>{module === "proposals" ? "Assigned module heads already receive proposal notifications." : "Notification contacts do not grant approval access."}</p></div>
      </section>
    </fieldset>
    <footer className="module-heads-footer"><p role="status" className={dirty ? "is-unsaved" : ""}>{saving ? "Saving reviewer settings…" : notice || (dirty ? "You have unsaved changes." : "All changes saved.")}</p><button type="submit" className="studio-button primary" disabled={saving || !dirty || !data.can_manage}>{saving ? "Saving…" : "Save module heads"}</button></footer>
  </form>;
}
