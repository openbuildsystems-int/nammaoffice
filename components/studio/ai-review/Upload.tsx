'use client';
import { useRef, useState, type FormEvent } from 'react';
import { request } from '@/lib/studio/client';
import { checkLabels, reviewDestination, type ReviewBootstrap, type ReviewDetail } from '@/lib/studio/ai-review-model';
import { ReviewPeople, reviewApi as api, useReviewDraft } from './shared';

export function ReviewUploadForm({bootstrap,ownerId,onSaved,onCancel}:{bootstrap:ReviewBootstrap;ownerId:string;onSaved:(r:ReviewDetail)=>void;onCancel:()=>void}) {
  const profiles=bootstrap.profiles.filter(p=>p.active);
  // Keep the displayed destination fixed until the uploader starts a new form.
  const [connection]=useState({provider:bootstrap.provider,model:bootstrap.model});
  const [value,setValue]=useState({title:'',profile_id:profiles[0]?.id??'',expected_facts:'',shared_ids:[] as string[],consent:false});
  const [file,setFile]=useState<File|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const id=useRef(''),last=useRef('');
  useReviewDraft(!!(value.title || file || value.expected_facts || value.shared_ids.length || busy));
  const profile=profiles.find(p=>p.id===value.profile_id);
  async function submit(e:FormEvent) {
    e.preventDefault();setError('');if(!file){setError('Choose a document.');return;}if(file.size>10*1024*1024){setError('Choose a document of 10 MB or smaller.');return;}
    setBusy(true);
    const fingerprint=JSON.stringify(value)+[file.name,file.size,file.lastModified].join(':');
    if (last.current!==fingerprint || !id.current) {id.current=crypto.randomUUID();last.current=fingerprint;}
    const form=new FormData();form.set('data',JSON.stringify({...value,...connection,request_id:id.current}));form.set('file',file);
    try {onSaved(await request<ReviewDetail>(api,{method:'POST',body:form}));}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <form className="studio-card ai-panel" onSubmit={submit}><h2>New document review</h2><p>Choose a checklist and add the facts this particular document should match.</p>{error&&<p className="studio-alert" role="alert">{error}</p>}<fieldset className="ai-fields" disabled={busy || !bootstrap.ready}><div className="ai-grid"><label>Review title<input required minLength={2} maxLength={200} value={value.title} onChange={e=>setValue({...value,title:e.target.value})} placeholder="Customer agreement · October"/></label><label>Review checklist<select aria-label="Review checklist" required value={value.profile_id} onChange={e=>setValue({...value,profile_id:e.target.value})}><option value="" disabled>Select a checklist</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="ai-wide">Document<input required type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e=>{setFile(e.target.files?.[0]??null);id.current='';}}/><small>PDF or DOCX · up to 10 MB · PDF up to 50 pages. Word reviews cover text; use PDF to include images and page layout.</small></label><label className="ai-wide">Expected facts for this document<textarea maxLength={10000} rows={5} value={value.expected_facts} onChange={e=>setValue({...value,expected_facts:e.target.value})} placeholder="For example: Customer legal name, site address, agreed rate, deposit, agreement dates and lock-in period."/><small>Without a reference, the AI can flag inconsistencies but cannot confirm whether a real-world fact is correct.</small></label></div>{profile&&<details className="ai-reference"><summary>View checklist · version {profile.revision}</summary><p>{profile.checks.map(c=>checkLabels[c]).join(' · ')}</p>{profile.instructions&&<p>{profile.instructions}</p>}{profile.required_sections&&<><strong>Required sections</strong><p>{profile.required_sections}</p></>}{profile.reference_text&&<><strong>Approved reference</strong><p>{profile.reference_text}</p></>}</details>}<ReviewPeople people={bootstrap.people.filter(p=>p.id!==ownerId)} value={value.shared_ids} onChange={shared_ids=>setValue({...value,shared_ids})}/><label className="ai-check ai-consent"><input required type="checkbox" checked={value.consent} onChange={e=>setValue({...value,consent:e.target.checked})}/><span>Send this document and its review criteria to {reviewDestination(connection.provider)} for review using {connection.model}. I will verify suggestions before using the document.</span></label></fieldset><div className="ai-actions"><button className="studio-button primary" disabled={busy || !bootstrap.ready || !profiles.length}>{busy?'Uploading…':'Start AI review'}</button><button className="studio-button" type="button" disabled={busy} onClick={onCancel}>Discard upload</button></div><small>The original stays unchanged. Reviews remain separate from proposal and reimbursement approvals.</small></form>;
}
