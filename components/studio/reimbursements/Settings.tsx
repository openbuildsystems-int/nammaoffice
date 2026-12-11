'use client';
import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { request } from '@/lib/studio/client';
import { X } from 'lucide-react';
import { defaultApprovalLabels, independentApprovalPath, reimbursementStages, type ApprovalLevel, type ReimbursementPerson, type ReimbursementSettings } from '@/lib/studio/reimbursement-model';
import { useDraftNavigation } from '../DraftNavigation';

function People({ label, people, value, onChange }: { label: string; people: ReimbursementPerson[]; value: string[]; onChange: (ids: string[]) => void }) {
  const [search, setSearch] = useState('');
  const choices = people.filter(p => (p.active || value.includes(p.id)) && `${p.name} ${p.email}`.toLowerCase().includes(search.toLowerCase()));
  return <fieldset className="reim-people"><legend>{label}</legend>
    {!!value.length && <ul className="reim-person-tags" aria-label={`Selected ${label.toLowerCase()}`}>{value.map(id => <li key={id}><span>{people.find(p => p.id === id)?.name ?? 'Unavailable person'}</span><button type="button" aria-label={`Remove ${people.find(p => p.id === id)?.name ?? 'unavailable person'} from ${label.toLowerCase()}`} onClick={() => onChange(value.filter(item => item !== id))}><X size={14} /></button></li>)}</ul>}
    <input aria-label={`Search ${label.toLowerCase()}`} placeholder="Search name or email" value={search} onChange={e => setSearch(e.target.value)} />
    <p className="studio-muted">{value.length ? `${value.length} assigned` : 'No staff assigned yet'}</p>
    <div className="reim-people-list">{choices.map(p => <label key={p.id}><input type="checkbox" checked={value.includes(p.id)} disabled={!p.active && !value.includes(p.id)} onChange={e => onChange(e.target.checked ? [...value, p.id] : value.filter(id => id !== p.id))} /><span>{p.name}<small>{p.email}{!p.active ? ' · unavailable — remove this assignment' : ''}</small></span></label>)}{!choices.length && <p>No matching staff with Reimbursements access. Ask the super admin to grant access in Team & access.</p>}</div></fieldset>;
}
export function ReimbursementSettingsPanel({ onSaved }: { onSaved: () => void }) {
  const { data, error, mutate } = useSWR<ReimbursementSettings>('/api/studio/reimbursements/settings', request, { revalidateOnFocus: false });
  if (error) return <div className="studio-alert" role="alert">{error.message}<button className="studio-button" onClick={() => void mutate()}>Reload settings</button></div>;
  if (!data) return <p role="status">Loading settings…</p>;
  return <SettingsEditor key={data.revision} initial={data} onSaved={value => { void mutate(value, false); onSaved(); }} />;
}
function SettingsEditor({ initial, onSaved }: { initial: ReimbursementSettings; onSaved: (v: ReimbursementSettings) => void }) {
  const [value, setValue] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [expanded, setExpanded] = useState(''), [search, setSearch] = useState('');
  const guard = useDraftNavigation(), locked = useRef(false), dirty = JSON.stringify(value) !== JSON.stringify(initial);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) { errorRef.current?.focus(); errorRef.current?.scrollIntoView({ block: 'center' }); } }, [error]);
  useEffect(() => {
    guard.register(dirty || busy ? async () => { setError('Save your reimbursement settings before leaving.'); throw new Error('Unsaved settings'); } : null);
    const warn = (event: BeforeUnloadEvent) => { if (dirty || busy) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { guard.register(null); window.removeEventListener('beforeunload', warn); };
  }, [dirty, busy, guard]);
  function updateDepartment(id: string, change: Partial<ReimbursementSettings['departments'][number]>) { setValue(previous => ({ ...previous, departments: previous.departments.map(d => d.id === id ? { ...d, ...change } : d) })); }
  const liveIds = new Set(value.people.filter(p => p.active).map(p => p.id));
  return <section className="reim-settings"><h2>Reimbursement settings</h2><p className="studio-muted">Choose a department to assign its heads. Approvals follow the enabled levels in order, then finance records payment. Each level needs a different person; the requester cannot approve or record their own payment.</p>
    <p className="studio-note">The flow chart departments and head names are included below. Assign their staff logins and the finance team before activating them. Kongu and Delta are separate Front Desk routes; Ops is their L2 review.</p>
    <details className="reim-settings-help"><summary>How changes affect existing requests</summary><p className="studio-muted">New submissions use these settings. Existing requests keep their submitted levels and head names. To replace pending reviewers, save here, open the request and choose <strong>Reassign pending review</strong>. Completed approvals remain unchanged.</p></details>
    {error && <div className="studio-alert" role="alert" ref={errorRef} tabIndex={-1}>{error}</div>}
    <form onSubmit={async e => { e.preventDefault(); if (locked.current) return; locked.current = true; setBusy(true); setError(''); try { const result = await request<ReimbursementSettings>('/api/studio/reimbursements/settings', { method: 'PUT', body: JSON.stringify({ revision: value.revision, finance_ids: value.finance_ids, departments: value.departments }) }); guard.register(null); onSaved(result); } catch (cause) { setError((cause as Error).message); } finally { locked.current = false; setBusy(false); } }}>
      <fieldset disabled={busy} className="reim-fields"><section className="studio-card reim-panel"><h3>Finance team</h3><p className="studio-muted">Receives approved requests and uploads the bank transfer receipt. Add backup people so finance staff can submit their own expenses.</p><People label="Finance staff" people={value.people} value={value.finance_ids} onChange={finance_ids => setValue(previous => ({ ...previous, finance_ids }))} /></section>
        <label className="reim-department-search">Find a department<input type="search" placeholder="Department or head name" value={search} onChange={e => setSearch(e.target.value)} /></label>
        {value.departments.map((d, index) => {
          const stages = reimbursementStages(d), levels = stages.map(s => s.level);
          const ready = independentApprovalPath(stages.map(s => s.ids.filter(id => liveIds.has(id)))) && value.finance_ids.some(id => liveIds.has(id));
          const matches = `${d.name} ${stages.map(s => s.label).join(' ')}`.toLowerCase().includes(search.toLowerCase());
          return <section className="studio-card reim-department" key={d.id} aria-label={`Department ${index + 1}`} hidden={!matches}>
            <details open={expanded === d.id}>
              <summary onClick={e => { e.preventDefault(); setExpanded(expanded === d.id ? '' : d.id); }}>
                <span className="reim-department-title"><strong>{d.name || 'New department'}</strong><small>{d.active ? 'Active' : 'Inactive'} · {ready ? 'Assignments complete' : 'Needs staff assignments'}</small></span>
                <span className="reim-route-summary">{stages.map(s => <span key={s.level}><b>L{s.level}</b> {s.label}</span>)}<span>Finance payment</span></span>
              </summary>
              <div className="reim-department-body"><div className="reim-grid"><label>Department name<input required maxLength={100} value={d.name} onInvalid={() => { setExpanded(d.id); setSearch(''); }} onChange={e => updateDepartment(d.id, { name: e.target.value })} /></label><label className="reim-checkbox"><input type="checkbox" checked={d.active} onChange={e => updateDepartment(d.id, { active: e.target.checked })} />Active for new submissions</label></div>
                <div className="reim-levels">{([1,2,3] as const).map(level => {
                  const enabled = levels.includes(level), key = level === 1 ? 'reviewer_ids' : level === 2 ? 'second_ids' : 'third_ids';
                  return <section className="reim-level" key={level} aria-label={`Approval level ${level}`}>
                    <label className="reim-checkbox"><input type="checkbox" checked={enabled} disabled={enabled && levels.length === 1} onChange={e => updateDepartment(d.id, { approval_levels: (e.target.checked ? [...levels, level].sort() : levels.filter(l => l !== level)) as ApprovalLevel[] })} />Require L{level} approval</label>
                    {enabled ? <><label>Head / role name (L{level})<input required maxLength={100} value={d.level_labels?.[level - 1] ?? defaultApprovalLabels[level - 1]} onInvalid={() => { setExpanded(d.id); setSearch(''); }} onChange={e => updateDepartment(d.id, { level_labels: (d.level_labels ?? defaultApprovalLabels).map((label, i) => i === level - 1 ? e.target.value : label) })} /></label>
                      <People label={level === 1 ? 'Department reviewers' : level === 2 ? 'Second approvers' : 'VP approvers (L3)'} people={value.people} value={d[key] ?? []} onChange={ids => updateDepartment(d.id, { [key]: ids })} /></> : <p className="studio-muted">This route skips L{level}.</p>}
                  </section>;
                })}</div>
                {!ready && <p className="studio-note">Keep this department inactive until each required level and finance has an active staff login with Reimbursements access assigned. A head name alone does not send notifications.</p>}
                <p className="studio-muted">One eligible person completes each level. Add alternate reviewers for absences and the heads’ own expenses.</p>
              </div>
            </details>
          </section>;
        })}
        <button className="studio-button" type="button" onClick={() => { const id = crypto.randomUUID(); setSearch(''); setExpanded(id); setValue(previous => ({ ...previous, departments: [...previous.departments, { id, name: '', active: false, reviewer_ids: [], second_ids: [], third_ids: [], approval_levels: [1,2], level_labels: [...defaultApprovalLabels] }] })); }}>Add department</button>
      </fieldset><div className="reim-actions"><button className="studio-button" type="button" disabled={busy || !dirty} onClick={() => { setValue(initial); setError(''); }}>Discard changes</button><button className="studio-button primary" disabled={busy || !dirty}>{busy ? 'Saving settings…' : 'Save settings'}</button></div>
    </form>
  </section>;
}
