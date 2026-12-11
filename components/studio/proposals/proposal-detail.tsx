"use client";

import * as React from "react";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Copy, Archive, ArrowUpRight, CheckCircle2, Download, Mail, RefreshCw, ShieldCheck, Users, XCircle } from "lucide-react";
import { useActionDialog } from "@/components/ui/ActionDialog";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";
import { StatusBadge } from "./proposal-list";
import { proposalPricing } from "@/lib/proposal-pricing";
import { ProposalDiscussion } from "./proposal-discussion";
import { ApiError, EVENT_LABEL, PROPOSALS_API, api, errorText, fetcher, inr, whenText, type Bootstrap, type ProposalDetail as Detail, type VersionOut } from "./types";

export function ProposalDetail({ id, initialData, bootstrap, onBack, onRegenerate, onClone }: { id: string; initialData?: Detail; bootstrap: Bootstrap; onBack: () => void; onRegenerate: (d: Detail, v: VersionOut) => void; onClone: (d: Detail, v: VersionOut) => void }) {
  const { data, error, isLoading, mutate } = useSWR<Detail>(`${PROPOSALS_API}/${id}`, fetcher, {
    fallbackData: initialData, revalidateOnMount: initialData ? false : undefined,
    refreshInterval: latest => latest?.notifications?.queued ? 5000 : latest?.status === "pending_approval" ? 20000 : 0,
  });
  const { mutate: mutateCache } = useSWRConfig();
  const { confirm, dialog } = useActionDialog();
  const [selected, setSelected] = React.useState<number | null>(initialData?.current_version ?? null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [decision, setDecision] = React.useState<"approve" | "reject" | null>(null);
  const [decisionVersion, setDecisionVersion] = React.useState<number | null>(null);
  const [note, setNote] = React.useState("");
  const [decisionError, setDecisionError] = React.useState("");
  const [actionError, setActionError] = React.useState("");
  const mutationLock = React.useRef(false);
  const cancelDecision = React.useRef<HTMLButtonElement>(null);
  const decisionOpener = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (data && selected === null) setSelected(data.current_version);
  }, [data, selected]);

  if (isLoading && !data) return <div className="proposal-loading" role="status" aria-label="Loading proposal"><Skeleton className="h-28 w-full" /><Skeleton className="h-[60vh] w-full" /></div>;
  if (!data) return <div className="proposal-error" role="alert"><p>{error ? errorText(error) : "Proposal not found."}</p><Button variant="outline" onClick={() => void mutate()}>Try again</Button><Button variant="outline" onClick={onBack}>All proposals</Button></div>;

  const version = data.versions.find(v => v.version === (selected ?? data.current_version)) ?? data.versions[0];
  const currentVersion = data.versions.find(v => v.version === data.current_version) ?? version;
  const pricing = version ? proposalPricing(version.inputs.seat_count, version.inputs.price_per_seat, version.inputs.standard_price_per_seat, version.inputs.terms.gst, version.inputs.addons) : null;
  const isCurrent = version?.version === data.current_version;
  const approvedCurrent = !!version && isCurrent && version.status === "approved";
  const viewerUrl = version ? `${PROPOSALS_API}/${data.id}/versions/${version.version}/${approvedCurrent ? "view.pdf" : "preview.pdf"}` : "";
  const sample = data.client_name.startsWith("SAMPLE · ");
  const selfReview = data.created_by === bootstrap.me.user_id || currentVersion?.generated_by === bootstrap.me.user_id;
  const notifications = data.notifications ?? { queued: 0, sent: 0, failed: 0, cancelled: 0 };

  async function change(label: string, operation: () => Promise<Detail>) {
    if (mutationLock.current) throw new Error("Another change is still being saved. Please wait.");
    mutationLock.current = true; setBusy(label); setActionError("");
    try {
      const updated = await operation();
      await mutate(updated, { revalidate: false });
      void mutateCache(key => typeof key === "string" && key.startsWith(`${PROPOSALS_API}?`), undefined, { revalidate: true });
      return updated;
    } catch (cause) { throw new Error(errorText(cause)); }
    finally { mutationLock.current = false; setBusy(null); }
  }

  function openDecision(next: "approve" | "reject") {
    decisionOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!data) return;
    setDecisionVersion(data.current_version); setNote(""); setDecisionError(""); setDecision(next);
  }
  async function decide(event: React.FormEvent) {
    event.preventDefault(); if (!decision || !data || decisionVersion === null || mutationLock.current) return;
    if (decision === "reject" && !note.trim()) { setDecisionError("Explain what needs to change before rejecting this proposal."); return; }
    try {
      await change(decision, () => api<Detail>("POST", `/${data.id}/${decision}`, { note: note.trim(), version: decisionVersion }));
      toast.success(decision === "approve" ? "Proposal approved. The final PDF is ready." : "Changes requested. The author’s notification is queued.");
      setDecision(null); setNote("");
    } catch (cause) { setDecisionError(errorText(cause)); void mutate(); }
  }
  async function retryEmails() {
    if (!data || mutationLock.current) return;
    try { await change("emails", () => api<Detail>("POST", `/${data.id}/notifications/retry`)); toast.success("Eligible failed notifications have been queued again."); }
    catch (cause) { setActionError(errorText(cause)); }
  }
  async function archive() {
    if (!data) return;
    await confirm({ title: "Archive this proposal?", description: "This removes the proposal from the active list. Its versions and discussion remain in the archive.", confirmLabel: "Archive proposal", tone: "danger", onConfirm: async () => { await change("archive", () => api<Detail>("POST", `/${data.id}/archive`, { version: data.current_version })); toast.success("Proposal archived."); } });
  }
  async function download() {
    if (!data || !version || mutationLock.current) return;
    mutationLock.current = true; setBusy("download"); setActionError("");
    try {
      const response = await fetch(`${PROPOSALS_API}/${data.id}/versions/${version.version}/download.pdf`, { cache: "no-store", signal: AbortSignal.timeout(30000) });
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event("studio-session-expired"));
        const detail = await response.json().catch(() => ({ error: "Could not download this proposal." }));
        throw new ApiError(response.status, detail.detail ?? detail);
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a"); link.href = objectUrl; link.download = `${data.ref_no}-v${version.version}.pdf`;
      document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (cause) { setActionError(errorText(cause)); void mutate(); }
    finally { mutationLock.current = false; setBusy(null); }
  }

  return <div className="space-y-5">{dialog}
    <section className="proposal-review-header">
      <div className="proposal-review-heading"><div><h2>{sample ? data.client_name.slice(9) : data.client_name}</h2><p>{data.ref_no} · {data.location_name ?? "Location unavailable"} · Version {data.current_version}{sample ? " · Sample proposal" : ""}</p></div><StatusBadge status={data.status} /></div>
      <div className="proposal-review-actions">
        {data.permissions.can_decide && isCurrent ? <><Button size="sm" onClick={() => openDecision("approve")} disabled={busy !== null}><CheckCircle2 />Approve</Button><Button size="sm" variant="outline" onClick={() => openDecision("reject")} disabled={busy !== null}><XCircle />Reject</Button></> : null}
        {data.permissions.can_download && isCurrent ? <Button size="sm" onClick={download} disabled={busy !== null}><Download />{busy === "download" ? "Downloading…" : "Download PDF"}</Button> : null}
        {data.permissions.can_regenerate && currentVersion ? <Button size="sm" variant="outline" onClick={() => onRegenerate(data, currentVersion)} disabled={busy !== null}><RefreshCw />Edit and regenerate</Button> : null}
        {currentVersion && <Button size="sm" variant="outline" onClick={() => onClone(data, currentVersion)} disabled={busy !== null}><Copy />Clone proposal</Button>}
        {data.permissions.can_archive ? <Button size="sm" variant="ghost" onClick={() => void archive()} disabled={busy !== null}><Archive />Archive</Button> : null}
      </div>
    </section>
    {error && <div className="proposal-inline-error" role="alert">Could not refresh this proposal. <button type="button" onClick={() => void mutate()}>Try again</button></div>}
    {actionError && <div className="proposal-inline-error" role="alert">{actionError}</div>}
    {data.status === "pending_approval" && <div className="proposal-approval-note pending"><ShieldCheck className="size-4 shrink-0" /><p>{data.permissions.can_decide ? selfReview ? "Review this version, then select Approve to make the final PDF available. As an administrator, you can approve proposals you create or regenerate." : "Review the current version, then approve it or request changes. One eligible reviewer can complete the review." : selfReview ? "Sent for review. Another eligible reviewer must approve your proposal before the final PDF can be downloaded." : "This proposal is awaiting an eligible reviewer’s decision."}</p></div>}
    {!isCurrent && version && <div className="proposal-approval-note pending">You’re viewing version {version.version}. Approval and download apply to the current version, v{data.current_version}.</div>}
    {data.status === "rejected" && isCurrent && version?.decision_note && <div className="proposal-inline-error"><strong>Changes requested:</strong> {version.decision_note}</div>}
    {data.status === "approved" && isCurrent && <div className="proposal-approval-note"><CheckCircle2 className="size-4 shrink-0" /><p>Approved {version?.decided_at ? whenText(version.decided_at) : ""}. Your final PDF is ready. Editing creates a new version for approval.</p></div>}
    <div className="proposal-review-grid">
      <div className="proposal-document-and-discussion">
        <section className="proposal-document-panel" aria-label="Proposal document"><div className="proposal-document-toolbar"><label className="sr-only" htmlFor="proposal-version">Document version</label><select id="proposal-version" value={version?.version ?? ""} disabled={busy !== null} onChange={event => setSelected(Number(event.target.value))}>{data.versions.map(item => <option key={item.id} value={item.version}>Version {item.version} · {item.status === "pending" ? "Awaiting approval" : item.status}{item.version === data.current_version ? " (current)" : ""}</option>)}</select><span>{approvedCurrent ? "Approved PDF" : "Draft preview"}</span>{version && <a href={viewerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">Open in new tab <ArrowUpRight className="size-3" /></a>}</div>{version && <iframe key={viewerUrl} title={`Proposal ${data.ref_no} v${version.version}`} src={viewerUrl} />}</section>
        <ProposalDiscussion comments={data.comments ?? []} currentVersion={data.current_version} viewingVersion={version?.version ?? data.current_version} canComment={!!data.permissions.can_comment} disabled={busy !== null} onCurrentVersion={() => setSelected(data.current_version)} onPost={payload => change("comment", () => api<Detail>("POST", `/${data.id}/comments`, payload))} />
      </div>
      <aside className="space-y-4">
        <section className="proposal-review-routing"><h3><Users size={16} aria-hidden="true" />Eligible reviewers</h3>{data.approvers?.length ? <ul>{data.approvers.map(person => <li key={person.id}><strong>{person.name || person.email}</strong><span>{person.email}</span></li>)}</ul> : <p>No eligible reviewers are currently available. Ask an administrator to update the module heads.</p>}<div className="proposal-mail-status"><h4><Mail size={15} aria-hidden="true" />Email notifications</h4><p>{notifications.queued > 0 && <span>{notifications.queued} queued</span>}{notifications.sent > 0 && <span title="Accepted by the email provider; inbox delivery is not guaranteed.">{notifications.sent} sent</span>}{notifications.failed > 0 && <span className="is-failed">{notifications.failed} failed</span>}{notifications.cancelled > 0 && <span>{notifications.cancelled} cancelled</span>}{!Object.values(notifications).some(Boolean) && <span>No email deliveries recorded.</span>}</p>{notifications.queued > 0 && <small>Emails are waiting to be sent. Review access is already available.</small>}{notifications.failed > 0 && <><small className="is-failed">Email delivery needs attention. Review access is unaffected.</small>{bootstrap.me.is_admin ? <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => void retryEmails()}><RefreshCw size={14} />{busy === "emails" ? "Retrying…" : "Retry emails"}</Button> : <small>Ask an administrator to retry the email notifications.</small>}</>}</div></section>
        {version && <section className="proposal-version-summary"><h3>Version {version.version} at a glance</h3><div className="proposal-version-total">{inr(pricing?.total ?? NaN)} <small>/ month</small></div><p className="text-xs text-muted-foreground">Inclusive of {pricing?.rate ?? "—"}% GST · {version.inputs.seat_count} seats × {inr(pricing?.seat ?? NaN)}</p>{!!version.inputs.addons?.length && <div className="mt-3 space-y-2 text-xs">{pricing?.lines.map(a => <p key={a.addon_id}>{a.quote?.name} · {a.quantity} {a.quote?.unit_label} · {inr(a.total)} ({a.quote?.billing_period === "monthly" ? "monthly" : a.quote?.billing_period === "one_time" ? "one-time" : "estimated usage"})</p>)}<p className="text-muted-foreground">Monthly addons are included above. One-time and usage charges are separate. All amounts include GST.</p></div>}{!!pricing?.discountPercent && <p className="mt-2 text-sm text-emerald-700">Discount: {inr(pricing.discountMonthly)} / month ({pricing.discountPercent}%)</p>}<dl><div><dt>Configuration</dt><dd>{version.inputs.configuration_type}</dd></div><div><dt>Proposal date</dt><dd>{version.inputs.proposal_date}</dd></div><div><dt>Valid for</dt><dd>{version.inputs.validity_days} days</dd></div><div><dt>Lock-in</dt><dd>{version.inputs.terms.lock_in}</dd></div><div><dt>Deposit</dt><dd>{version.inputs.terms.security_deposit}</dd></div><div><dt>Document</dt><dd>{version.page_count} pages</dd></div><div><dt>Generated</dt><dd>{whenText(version.generated_at)}</dd></div></dl></section>}
        <section className="proposal-history"><h3>Activity & approvals</h3><ol>{data.events.map(event => <li key={event.id}><span className="proposal-history-dot" /><div><strong>{EVENT_LABEL[event.action] ?? event.action}{typeof event.detail.version === "number" ? ` · v${event.detail.version}` : ""}</strong><p>{event.actor_email}<br />{whenText(event.at)}</p>{typeof event.detail.note === "string" && event.detail.note ? <p>“{event.detail.note}”</p> : null}</div></li>)}</ol></section>
      </aside>
    </div>
    <Dialog open={decision !== null} onOpenChange={open => { if (!open && !mutationLock.current) setDecision(null); }}><DialogContent showCloseButton={busy === null} className="proposal-decision-dialog" onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (mutationLock.current) event.preventDefault(); }} onOpenAutoFocus={event => { event.preventDefault(); cancelDecision.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); if (decisionOpener.current?.isConnected) decisionOpener.current.focus(); }}>
      <DialogHeader><span className={`proposal-decision-icon ${decision ?? ""}`} aria-hidden="true">{decision === "reject" ? <XCircle size={24} /> : <ShieldCheck size={24} />}</span><DialogTitle>{decision === "reject" ? "Request changes" : "Approve proposal?"}</DialogTitle><DialogDescription>{decision === "reject" ? "Explain what needs to change. Your feedback will be added to the discussion and the author will be notified." : "Approval makes the final PDF available to download and notifies the author."}</DialogDescription></DialogHeader>
      <div className="proposal-decision-context"><strong>{data.client_name}</strong><span>{data.ref_no} · Version {decisionVersion}</span></div>
      <form onSubmit={decide} noValidate><label htmlFor="proposal-decision-note">{decision === "reject" ? "Changes required" : "Approval note (optional)"}</label><Textarea id="proposal-decision-note" value={note} onChange={event => { setNote(event.target.value); setDecisionError(""); }} rows={4} maxLength={2000} disabled={busy !== null} aria-invalid={decisionError ? true : undefined} aria-describedby={decisionError ? "proposal-decision-error" : undefined} placeholder={decision === "reject" ? "Describe the pricing, terms or configuration to update." : "Add a note for the author."} />{decisionError && <p id="proposal-decision-error" className="proposal-inline-error" role="alert">{decisionError}</p>}<DialogFooter><Button ref={cancelDecision} type="button" variant="outline" onClick={() => setDecision(null)} disabled={busy !== null}>Cancel</Button><Button type="submit" variant={decision === "reject" ? "destructive" : "default"} disabled={busy !== null}>{busy ? "Saving decision…" : decision === "reject" ? "Reject proposal" : "Approve proposal"}</Button></DialogFooter></form>
    </DialogContent></Dialog>
  </div>;
}
