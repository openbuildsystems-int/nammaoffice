"use client";
import { useRef, useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import type { EntryData } from "@/lib/studio/validation";
import { employmentTypes, workModes, experienceLabel, type OpportunityDetails } from "@/lib/opportunities";
import { request } from "@/lib/studio/client";

type Props = { data: EntryData; onChange: <K extends keyof EntryData>(key: K, value: EntryData[K]) => void; ensureSaved: () => Promise<{ id: string }>; onBusyChange: (busy: boolean) => void; entryId: string; disabled: boolean };
function Tags({ label, values, onChange, limit }: { label: string; values: string[]; onChange: (values: string[]) => void; limit: number }) {
  const [text, setText] = useState("");
  function add() {
    const items = text.split(/[,\n]/).map(item => item.trim().slice(0, 60)).filter(Boolean);
    if (items.length) { onChange([...new Set([...values, ...items])].slice(0, limit)); setText(""); }
  }
  return <div className="studio-field"><label>{label}<input value={text} maxLength={1500} placeholder="Type a value and press Enter" onChange={event => setText(event.target.value)} onBlur={add} onKeyDown={event => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); add(); } }} /></label>
    <div className="studio-row" style={{ flexWrap: "wrap", marginTop: 8 }}>{values.map(value => <button type="button" className="studio-button small" key={value} aria-label={`Remove ${value}`} onClick={() => onChange(values.filter(item => item !== value))}>{value}<X size={12} /></button>)}</div><small>Up to {limit}. You can paste a comma-separated list.</small>
  </div>;
}
export function OpportunityFields({ data, onChange, ensureSaved, onBusyChange, entryId, disabled }: Props) {
  const candidate = data.opportunity;
  const [uploading, setUploading] = useState(false), [error, setError] = useState(""), [filename, setFilename] = useState("");
  const lock = useRef(false);
  function change<K extends keyof OpportunityDetails>(key: K, value: OpportunityDetails[K]) { onChange("opportunity", { ...candidate, [key]: value }); }
  async function upload(file?: File) {
    if (!file || lock.current) return;
    if (file.size > 5 * 1024 * 1024) { setError("The PDF resume must be 5 MB or smaller."); return; }
    lock.current = true; setUploading(true); onBusyChange(true); setError("");
    try {
      const saved = await ensureSaved(), body = new FormData(); body.set("file", file);
      const result = await request<{ id: string; filename: string }>(`/api/studio/opportunities/${saved.id}/resume`, { method: "POST", body });
      change("resumeId", result.id); setFilename(result.filename);
    } catch (cause) { setError((cause as Error).message); }
    finally { lock.current = false; setUploading(false); onBusyChange(false); }
  }
  function detail(key: "headline" | "city" | "availability" | "education" | "experience" | "email" | "phone" | "linkedin" | "portfolio", label: string, area = false, type = "text") {
    return <label className="studio-field">{label}{area ? <textarea rows={5} value={candidate[key]} onChange={event => change(key, event.target.value)} /> : <input type={type} value={candidate[key]} onChange={event => change(key, event.target.value)} />}</label>;
  }
  return <fieldset disabled={disabled || uploading} style={{ minWidth: 0 }}>
    <h2 style={{ marginBottom: 10 }}>Candidate profile</h2><p className="studio-note" style={{ marginBottom: 22 }}>Publish approved professional details and a resume. Everything on a published profile is available to website visitors.</p>
    {candidate.sample && <p className="studio-alert">Fictional sample profile for demonstration.</p>}
    <label className="studio-field">Candidate name<input value={data.title} maxLength={180} onChange={event => onChange("title", event.target.value)} /></label>
    {detail("headline", "Professional title")}
    <label className="studio-field">Profile summary<textarea rows={4} maxLength={500} value={data.excerpt} onChange={event => onChange("excerpt", event.target.value)} /><small>A brief introduction to the candidate’s skills and the work they are looking for.</small></label>
    <div className="studio-two"><label className="studio-field">Field of work<input value={data.category} maxLength={80} placeholder="e.g. Engineering, Design, Operations" onChange={event => onChange("category", event.target.value)} /></label>{detail("city", "City")}</div>
    <div className="studio-two"><label className="studio-field">Years of experience<input type="number" min="0" max="60" step="0.5" value={candidate.experienceYears ?? ""} onChange={event => change("experienceYears", event.target.value === "" ? null : Number(event.target.value))} /><small>Use 0 for an early-career candidate.</small></label>{detail("availability", "Availability")}</div>
    <div className="studio-two"><label className="studio-field">Work arrangement<select value={candidate.workMode} onChange={event => change("workMode", event.target.value as OpportunityDetails["workMode"])}>{workModes.map(mode => <option key={mode}>{mode}</option>)}</select></label><label className="studio-field">Employment type<select value={candidate.employmentType} onChange={event => change("employmentType", event.target.value as OpportunityDetails["employmentType"])}>{employmentTypes.map(type => <option key={type}>{type}</option>)}</select></label></div>
    <Tags label="Skills" values={candidate.skills} onChange={values => change("skills", values)} limit={24} />
    {detail("experience", "Professional experience", true)}{detail("education", "Education & qualifications", true)}
    <Tags label="Languages" values={candidate.languages} onChange={values => change("languages", values)} limit={12} />
    <h2 style={{ margin: "24px 0 14px" }}>Resume</h2>
    {error && <p className="studio-alert" role="alert">{error}</p>}
    {candidate.resumeId && <p className="studio-row" style={{ marginBottom: 14 }}><FileText size={18} /><a href={`/api/studio/opportunities/${entryId}/resume?file=${candidate.resumeId}`} className="studio-button small">{filename || "Download saved resume"}</a><button type="button" className="studio-button small" onClick={() => { change("resumeId", ""); setFilename(""); }}>Remove from draft</button></p>}
    <label className="studio-field"><span className="studio-row"><Upload size={16} />{uploading ? "Uploading resume…" : candidate.resumeId ? "Replace PDF resume" : "Upload PDF resume"}</span><input type="file" accept="application/pdf,.pdf" onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} /><small>PDF only, up to 5 MB and 30 pages. Replacements stay private until you publish changes.</small></label>
    <h2 style={{ margin: "24px 0 14px" }}>Public contact links <small className="studio-muted">(optional)</small></h2>
    <div className="studio-two">{detail("email", "Public email", false, "email")}{detail("phone", "Public phone", false, "tel")}</div>
    {detail("linkedin", "LinkedIn URL", false, "url")}{detail("portfolio", "Portfolio URL", false, "url")}
    <label className="studio-field">Profile URL slug<input value={data.slug} maxLength={160} onChange={event => onChange("slug", event.target.value)} /><small>Changing a published URL keeps its previous URL working.</small></label>
  </fieldset>;
}
export function OpportunityPreview({ data }: { data: EntryData }) {
  const candidate = data.opportunity;
  return <article>{candidate.sample && <p className="studio-note">Fictional sample profile</p>}<p className="studio-muted">{data.category}</p><h1>{data.title || "Candidate name"}</h1><h2 style={{ marginTop: 10 }}>{candidate.headline}</h2><p className="studio-muted" style={{ margin: "15px 0" }}>{candidate.city} · {experienceLabel(candidate.experienceYears)} · {candidate.workMode} · {candidate.employmentType}</p><p>{data.excerpt}</p><p style={{ margin: "16px 0" }}>{candidate.skills.join(" · ")}</p>{[["Experience", candidate.experience], ["Education & qualifications", candidate.education], ["Languages", candidate.languages.join(", ")]].filter(([, text]) => text).map(([label, text]) => <section key={label} style={{ marginTop: 24 }}><h2>{label}</h2><p style={{ whiteSpace: "pre-line", marginTop: 10 }}>{text}</p></section>)}</article>;
}
