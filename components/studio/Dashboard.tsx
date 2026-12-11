"use client";
import Link from "next/link";
import { hasModule, isSuperAdmin, entryModuleByKind } from "@/lib/studio/permissions";
import { useCallback,useEffect,useState } from "react";
import { request } from "@/lib/studio/client";
import { sections } from "./sections";
import type { Actor } from "@/lib/studio/access";
import type { StudioStatus } from "@/lib/studio/status";
export function Dashboard({ actor, initialStatus: status }: { actor: Actor; initialStatus: StudioStatus }) {
 const contentSections = Object.entries(sections).filter(([kind]) => hasModule(actor, entryModuleByKind[kind as keyof typeof entryModuleByKind]));
 const tools = [
  { module: "proposals" as const, path: "proposals", title: "Proposal generator", description: "Create offers and track approvals." },
  { module: "enquiries" as const, path: "enquiries", title: "Enquiries", description: "Review incoming enquiries and follow up." },
  { module: "media" as const, path: "media", title: "Media library", description: "Upload, prepare and manage shared artwork." },
 ].filter(tool => hasModule(actor, tool.module));
 const create = contentSections.find(([kind]) => kind === "blog") || contentSections[0];
 return <>
  <div className="studio-heading"><div><p className="studio-muted" style={{ marginBottom: 6 }}>Your workspace</p><h1>Welcome, {actor.name.split(" ")[0]}</h1><p className="studio-muted">Your assigned tools and content, all in one place.</p></div>{create && <Link href={`/admin/${create[1].path}?new=1`} className="studio-button primary">{create[0] === "blog" ? "Create a story" : `New ${create[1].single}`}</Link>}</div>
  {status.mailProblem && <div className="studio-alert" role="alert">{status.mailProblem} Update the server email settings and restart the Studio.</div>}
  {isSuperAdmin(actor) && status.localMail && !status.mailProblem && <p className="studio-note" style={{ marginBottom: 16 }}>Email delivery is off (local mode). Invitations and password links are saved to <Link href="/admin/users">Local mail</Link> on the team page instead of being emailed.</p>}
  {!status.workerHealthy && <div className="studio-alert" role="alert">The background worker is not responding. Uploads will stay queued and scheduled content will wait until it restarts.</div>}
  {status.storage?.low && <div className="studio-alert" role="alert">Storage is running low ({(status.storage.freeBytes / 1024 ** 3).toFixed(1)} GB available). Arrange more disk space or review retained backups before uploading more media.</div>}
  {!!status.enquiriesNeedingFollowUp && <div className="studio-alert" role="alert"><Link href="/admin/enquiries">{status.enquiriesNeedingFollowUp} franchise enquiries need follow-up. Open enquiries.</Link></div>}
  {tools.length > 0 && <div className="studio-grid" style={{ marginBottom: 24 }}>{tools.map(tool => <Link className="studio-card" href={`/admin/${tool.path}`} key={tool.module}><h2>{tool.title}</h2><p className="studio-muted" style={{ marginTop: 10 }}>{tool.description}</p></Link>)}</div>}
  {contentSections.length > 0 && <><div className="studio-grid">{contentSections.map(([kind, section]) => { const count = status.counts.find(item => item.kind === kind); return <Link className="studio-card" href={`/admin/${section.path}`} key={kind}><h2>{section.label}</h2><div className="studio-stat">{count?.total ?? 0}</div><p className="studio-muted">{count?.published ?? 0} published</p></Link>; })}</div><section className="studio-card" style={{ marginTop: 24 }}><h2>A clear publishing workflow</h2><p className="studio-muted" style={{ marginTop: 12 }}>Save your work as a draft, preview it, then publish when it is ready. Changes to an existing page stay private until you publish them.</p><div className="studio-row" style={{ marginTop: 20 }}><span className="studio-badge">Draft</span>→<span className="studio-badge published">Published</span></div></section></>}
  {!contentSections.length && !tools.length && <section className="studio-card studio-empty"><h2>No sections assigned yet</h2><p>Your administrator can grant access to individual tools and content sections. Your account security settings are always available.</p><Link href="/admin/security" className="studio-button">Account security</Link></section>}
 </>;
}
export function Activity() {
 const [rows,setRows]=useState<{id:string;action:string;actor:string;entity_id:string;created_at:string}[]>([]);
 const [error,setError]=useState(""),[loading,setLoading]=useState(true);
 const load=useCallback(async(signal?:AbortSignal)=>{
  setLoading(true);setError("");
  try {const result=await request<typeof rows>("/api/studio/audit",{signal});if(!signal?.aborted)setRows(result);}
  catch(error){if(!signal?.aborted)setError((error as Error).message);}
  finally{if(!signal?.aborted)setLoading(false);}
 },[]);
 useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
 return <>
  <div className="studio-heading"><div><h1>Activity log</h1><p className="studio-muted">The latest 100 changes to content, media and staff access.</p></div></div>
  {error&&<div className="studio-alert" role="alert"><p>{error}</p><button className="studio-button small" onClick={()=>void load()}>Try again</button></div>}
  <div className="studio-card studio-scroll" style={{padding:0}} aria-busy={loading}>
   {loading?<div className="studio-loading-state" role="status"><span className="studio-spinner" aria-hidden="true"/>Loading activity…</div>:!rows.length?<div className="studio-empty"><h2>{error?"Activity is unavailable":"No activity yet"}</h2><p>{error?"Use Try again to reload recent changes.":"Changes to content, proposals and team access will appear here."}</p></div>:<table className="studio-table studio-activity-table"><thead><tr><th>Action</th><th>By</th><th>Time</th><th>Record</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.action.replaceAll("."," → ")}</td><td>{row.actor||"System"}</td><td><time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString("en-IN")}</time></td><td className="studio-activity-record">{row.entity_id||"—"}</td></tr>)}</tbody></table>}
  </div>
 </>;
}
