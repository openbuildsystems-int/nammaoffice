'use client';
import { useEffect, useState } from 'react';
import { useDraftNavigation } from '../DraftNavigation';
import type { ReviewPerson } from '@/lib/studio/ai-review-model';
export const reviewApi='/api/studio/ai-review';
export const reviewTime=(value:string)=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
export function useReviewDraft(dirty:boolean) {
  const {register}=useDraftNavigation();
  useEffect(()=>{
    if (!dirty) return;
    register(async()=>{throw new Error('Save or discard your changes first.');});
    const unload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',unload);
    return ()=>{register(null);window.removeEventListener('beforeunload',unload);};
  },[dirty,register]);
}
export function ReviewPeople({people,value,onChange,disabled=false}:{people:ReviewPerson[];value:string[];onChange:(ids:string[])=>void;disabled?:boolean}) {
  const [search,setSearch]=useState('');
  const missing=value.filter(id=>!people.some(p=>p.id===id));
  return <fieldset className="ai-people" disabled={disabled}><legend>Share with colleagues</legend><p>Selected colleagues can read the original, comment and mark findings as addressed. Administrators can see all reviews.</p><input type="search" aria-label="Search colleagues" placeholder="Search name or email" value={search} onChange={e=>setSearch(e.target.value)}/><div>{people.filter(p=>`${p.name} ${p.email}`.toLowerCase().includes(search.toLowerCase())).map(p=><label className="ai-check" key={p.id}><input type="checkbox" checked={value.includes(p.id)} onChange={e=>onChange(e.target.checked?[...value,p.id]:value.filter(id=>id!==p.id))}/><span>{p.name}<small>{p.email}</small></span></label>)}{missing.map(id=><label className="ai-check" key={id}><input type="checkbox" checked onChange={()=>onChange(value.filter(v=>v!==id))}/><span>Unavailable staff member<small>Uncheck to remove access.</small></span></label>)}</div></fieldset>;
}
