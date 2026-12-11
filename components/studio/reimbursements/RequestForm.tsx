'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { request } from '@/lib/studio/client';
import { indiaToday, rupeesInput, pendingApproval, reimbursementStages, type ReimbursementBootstrap, type ReimbursementDetail } from '@/lib/studio/reimbursement-model';
import { useDraftNavigation } from '../DraftNavigation';
import { useActionDialog } from '@/components/ui/ActionDialog';

export function RequestForm({ record, bootstrap, userName, onSaved, onCancel }: { record?: ReimbursementDetail; bootstrap: ReimbursementBootstrap; userName: string; onSaved: (r: ReimbursementDetail) => void; onCancel: () => void }) {
  const [form, setForm] = useState({ name: record?.name ?? userName, description: record?.description ?? '', invoice_number: record?.invoice_number ?? '', invoice_date: record?.invoice_date ?? indiaToday(), amount: record ? rupeesInput(record.amount_paise) : '', department_id: record?.department_id ?? '' });
  const [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), [error, setError] = useState('');
  const guard = useDraftNavigation(), dialogs = useActionDialog(), locked = useRef(false), attempt = useRef({ signature: '', id: '' });
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) { errorRef.current?.focus(); errorRef.current?.scrollIntoView({ block: 'center' }); } }, [error]);
  useEffect(() => {
    guard.register(dirty || busy ? async () => { setError('Save your reimbursement or cancel editing before leaving this page.'); throw new Error('Unsaved reimbursement'); } : null);
    const warn = (event: BeforeUnloadEvent) => { if (dirty || busy) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { guard.register(null); window.removeEventListener('beforeunload', warn); };
  }, [dirty, busy, guard]);
  function field(key: keyof typeof form, value: string) { setForm(previous => ({ ...previous, [key]: value })); setDirty(true); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (locked.current) return;
    const submit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'submit';
    const payload = { ...form, revision: record?.revision, submit };
    const signature = JSON.stringify([payload, file?.name, file?.size, file?.lastModified]);
    if (attempt.current.signature !== signature) attempt.current = { signature, id: crypto.randomUUID() };
    const data = new FormData(); data.set('data', JSON.stringify({ request_id: attempt.current.id, ...payload })); if (file) data.set('file', file);
    locked.current = true; setBusy(true); setError('');
    try {
      const result = await request<ReimbursementDetail>(`/api/studio/reimbursements${record ? `/${record.id}` : ''}`, { method: record ? 'PUT' : 'POST', body: data });
      setDirty(false); guard.register(null); onSaved(result);
    } catch (cause) { setError((cause as Error).message); }
    finally { locked.current = false; setBusy(false); }
  }
  async function cancel() { if (!dirty || await dialogs.confirm({ title: 'Discard unsaved changes?', description: 'Your last saved reimbursement will remain available.', confirmLabel: 'Discard changes', tone: 'danger' })) { guard.register(null); onCancel(); } }
  const active = bootstrap.departments.filter(d => d.active);
  const pending = record && pendingApproval(record) !== undefined;
  const canSave = active.length > 0 || Boolean(pending && form.department_id === record.department_id);
  const selectedDepartment = active.find(d => d.id === form.department_id);
  const stages = pending && record.department_id === form.department_id
    ? reimbursementStages(record).map(s => ({ ...s, names: s.ids.map(id => record.people.find(p => p.id === id)?.name ?? 'Unavailable person') }))
    : selectedDepartment?.stages;
  return <section className="studio-card reim-panel"><h2>{record ? `Edit ${record.ref_no}` : 'New reimbursement'}</h2><p className="studio-muted">Enter the invoice details. You can edit until the first required approval. Every submitted change is recorded and sent for review.</p>
    {error && <div className="studio-alert" role="alert" ref={errorRef} tabIndex={-1}>{error}</div>}
    {!canSave && <p className="studio-alert">An administrator needs to add an active department, reviewers and finance staff in Reimbursement settings before you can submit.</p>}
    <form onSubmit={save}>
      <fieldset disabled={busy} className="reim-fields"><div className="reim-grid">
        <label>Name<input required maxLength={160} value={form.name} onChange={e => field('name', e.target.value)} /></label>
        <label>Department<select aria-label="Department" required value={form.department_id} onChange={e => field('department_id', e.target.value)}><option value="">Select department</option>{record && !active.some(d => d.id === record.department_id) && <option value={record.department_id} disabled={!pending}>{record.department_name} ({pending ? 'existing request' : 'inactive'})</option>}{active.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        {!!stages?.length && <section className="reim-route-preview reim-wide" aria-label="Approval route"><h3>Who approves this request</h3><ol>{stages.map(s => <li key={s.level}><b>L{s.level} · {s.label}</b><small>{s.names.join(', ') || 'Staff assignment needed'}</small></li>)}<li><b>Finance payment</b><small>Bank transfer and receipt after approval</small></li></ol></section>}
        <label>Invoice number<input required maxLength={100} value={form.invoice_number} onChange={e => field('invoice_number', e.target.value)} /></label>
        <label>Invoice date<input required type="date" min="2000-01-01" max={indiaToday()} value={form.invoice_date} onChange={e => field('invoice_date', e.target.value)} /></label>
        <label>Amount (INR)<input aria-label="Amount (INR)" required inputMode="decimal" placeholder="0.00" pattern="(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?" value={form.amount} onChange={e => field('amount', e.target.value)} /><small>Enter the total amount to be reimbursed, including any tax.</small></label>
        <label>Invoice upload<input aria-label="Invoice upload" required={!record} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={e => { setFile(e.target.files?.[0] ?? null); setDirty(true); }} /><small>PDF, JPG, PNG or WebP · up to 10 MB.{record ? ' Leave empty to keep the current invoice.' : ''}</small></label>
        <label className="reim-wide">Description<textarea aria-label="Description" required maxLength={5000} rows={4} value={form.description} onChange={e => field('description', e.target.value)} /></label>
      </div></fieldset>
      <div className="reim-actions"><button className="studio-button" type="button" disabled={busy} onClick={() => void cancel()}>Cancel</button><button className="studio-button" type="submit" value="save" disabled={busy || !canSave}>{busy ? 'Saving…' : pending ? 'Save changes & notify' : 'Save draft'}</button>{!pending && <button className="studio-button primary" type="submit" value="submit" disabled={busy || !canSave}>{busy ? 'Saving…' : record?.status === 'rejected' ? 'Resubmit for approval' : 'Submit for approval'}</button>}</div>
    </form>{dialogs.dialog}
  </section>;
}
