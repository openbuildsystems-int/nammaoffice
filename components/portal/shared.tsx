'use client';
import {useCallback,useEffect,useId,useState,cloneElement,isValidElement,type ReactElement,type ReactNode} from 'react';
import {Eye,EyeOff} from 'lucide-react';
export async function api<T=unknown>(path:string,method='GET',data?:unknown):Promise<T>{
 const form=data instanceof FormData;
 const result=await fetch(path,{method,headers:data===undefined||form?undefined:{'content-type':'application/json'},body:data===undefined?undefined:form?data:JSON.stringify(data),cache:'no-store'});
 const payload=await result.json();if(!result.ok)throw new Error(payload.fieldErrors?Object.values(payload.fieldErrors).flat().slice(0,4).join(' '):payload.message||payload.error||'The request could not be completed.');return payload;
}
/** Ignore responses from previous filters, companies or unmounted screens. */
export function usePortalQuery<T>(path:string|null){
 const [version,setVersion]=useState(0);
 const [result,setResult]=useState<{path:string|null;data:T|null;error:string}>({path:null,data:null,error:''});
 useEffect(()=>{
  let active=true;
  if(path)api<T>(path).then(data=>{if(active)setResult({path,data,error:''});}).catch(error=>{if(active)setResult({path,data:null,error:(error as Error).message});});
  return()=>{active=false;};
 },[path,version]);
 const reload=useCallback(()=>setVersion(v=>v+1),[]);
 return {data:result.path===path?result.data:null,error:result.path===path?result.error:'',reload};
}
export function Field({label,hint,requirement,children}:{label:string;hint?:string;requirement?:'Required'|'Required to apply'|'Optional';children:ReactNode}){
 const id=useId();const description=[requirement?id+'-requirement':'',hint?id+'-hint':''].filter(Boolean).join(' ')||undefined;
 const control=isValidElement(children)&&typeof children.type==='string'&&['input','select','textarea'].includes(children.type)?cloneElement(children as ReactElement<{'aria-labelledby'?:string;'aria-describedby'?:string}>,{'aria-labelledby':id,'aria-describedby':description}):children;
 return <label className="p-field"><span className="p-field-heading"><span id={id}>{label}</span>{requirement&&<small className="p-field-requirement" id={id+'-requirement'}>{requirement}</small>}</span>{control}{hint&&<small id={id+'-hint'}>{hint}</small>}</label>;
}
export function Notice({error,message}:{error?:string;message?:string}){return <>{error&&<div className="p-alert" role="alert">{error}</div>}{message&&<div className="p-alert success" role="status">{message}</div>}</>;}
export function Password({label,value,onChange,autoComplete='current-password',minLength}:{label:string;value:string;onChange:(v:string)=>void;autoComplete?:string;minLength?:number}){
 const [show,setShow]=useState(false);return <Field label={label}><span className="p-password"><input aria-label={label} type={show?'text':'password'} required value={value} onChange={e=>onChange(e.target.value)} autoComplete={autoComplete} minLength={minLength} maxLength={128}/><button type="button" aria-label={(show?'Hide ':'Show ')+label.toLowerCase()} aria-pressed={show} onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></span></Field>;
}
export function Pager({page,pages,total,onChange}:{page:number;pages:number;total:number;onChange:(n:number)=>void}){return <div className="p-pagination"><span>{total} results · Page {page} of {pages}</span><div className="p-actions"><button className="p-button" disabled={page<=1} onClick={()=>onChange(page-1)}>Previous</button><button className="p-button" disabled={page>=pages} onClick={()=>onChange(page+1)}>Next</button></div></div>;}
export const dateText=(value:string)=>new Date(value).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
export const skills=(value:string)=>[...new Set(value.split(',').map(s=>s.trim()).filter(Boolean))];
export type PageData<T>={items:T[];page:number;pages:number;total:number};
export function Loading(){return <p className="p-note" role="status">Loading your workspace…</p>;}
