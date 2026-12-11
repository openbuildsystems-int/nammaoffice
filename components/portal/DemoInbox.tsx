'use client';
import Link from 'next/link';
import {Loading,Notice,dateText,usePortalQuery} from './shared';
type Message={id:string;subject:string;message:string;path:string|null;created_at:string;expired:boolean};
export function DemoInbox({base='/api/portal'}:{base?:string}){
 const {data,error,reload}=usePortalQuery<Message[]>(base+'/demo-mail');
 return <section><div className="p-topline"><div><p className="p-eyebrow">NammaOffice Opportunities</p><h1>Demo inbox</h1><p className="p-muted">Invitations and application updates for this demo account appear here. Demo messages are never sent as external emails.</p></div><button className="p-button" onClick={()=>void reload()}>Refresh messages</button></div><Notice error={error}/>{!data&&!error&&<Loading/>}{data?.length===0&&<div className="p-empty">No messages yet. Submit an application or invite this account to a company workspace.</div>}<div className="p-list">{data?.map(m=><article key={m.id} className="p-card"><p className="p-muted p-small">{dateText(m.created_at)}</p><h2>{m.subject}</h2><p>{m.message}</p>{m.expired?<span className="p-badge">Link expired</span>:m.path&&<Link className="p-button" href={m.path}>Open message</Link>}</article>)}</div></section>;
}
