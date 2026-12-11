import { requirePage } from "@/lib/studio/access";
import { query } from "@/lib/studio/db";
import { Shell } from "@/components/studio/Shell";
import { StudioLink } from "@/components/studio/DraftNavigation";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const actor = await requirePage({module:"enquiries"});
  const page = Math.max(1, Math.min(10000, Number((await searchParams).page) || 1));
  const rows = await query<{ id: string; status: string; payload: Record<string, string>; created_at: Date }>("SELECT id,status,payload,created_at FROM studio_enquiries ORDER BY created_at DESC LIMIT 26 OFFSET $1", [(Math.floor(page) - 1) * 25]);
  return <Shell actor={actor}><div className="studio-heading"><div><h1>Franchise enquiries</h1><p className="studio-muted">Historical records from the retired enquiry form. New franchise enquiries use the website’s direct contact links; no automatic enquiry emails are sent.</p></div></div><div className="studio-stack">{rows.slice(0,25).map(row => <article className="studio-card" key={row.id}><h2>{row.payload.name} · {row.payload.city}</h2><p className="studio-muted">{row.created_at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST · {row.status === "local" ? "Local test — no email sent" : row.status === "sent" ? "Accepted by email provider" : "Needs follow-up"}</p><dl>{Object.entries(row.payload).filter(([,value]) => value).map(([key,value]) => <div key={key} style={{marginTop:10}}><dt style={{fontWeight:600,textTransform:"capitalize"}}>{key}</dt><dd style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{value}</dd></div>)}</dl><p className="studio-muted" style={{marginTop:16,fontSize:12}}>Reference: {row.id}</p></article>)}{!rows.length && <div className="studio-card">No historical enquiries.</div>}</div><div className="studio-pagination">{page>1 && <StudioLink className="studio-button" href={`/admin/enquiries?page=${page-1}`}>Previous</StudioLink>}{rows.length>25 && <StudioLink className="studio-button" href={`/admin/enquiries?page=${page+1}`}>Next</StudioLink>}</div></Shell>;
}
