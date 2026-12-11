"use client";
import { useId, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { BookOpen, Newspaper, BriefcaseBusiness, Images, Quote, MapPin, Megaphone, Inbox, ShieldCheck, Receipt, ScanText, X, Check, type LucideIcon } from "lucide-react";
import { moduleLabels, type Module } from "@/lib/studio/permissions";
import "./ModuleAccess.css";

const details: Record<Module, { icon: LucideIcon; description: string }> = {
 opportunities: { icon: BriefcaseBusiness, description: "Publish candidate profiles and PDF resumes" },
 blogs: { icon: BookOpen, description: "Create, edit and publish blog posts" },
 news: { icon: Newspaper, description: "Manage news articles and announcements" },
 case_studies: { icon: BriefcaseBusiness, description: "Manage client stories and results" },
 logos: { icon: Images, description: "Manage client logos on the website" },
 testimonials: { icon: Quote, description: "Manage customer quotes and feedback" },
 promotions: { icon: Megaphone, description: "Manage hero posters and promotions" },
 locations: { icon: MapPin, description: "Manage centres, facilities and availability" },
 media: { icon: Images, description: "Upload, crop and manage shared images" },
 proposals: { icon: BriefcaseBusiness, description: "Create proposals and track approvals" },
 reimbursements: { icon: Receipt, description: "Submit expenses and use assigned approval or finance actions" },
 ai_review: { icon: ScanText, description: "Upload documents for AI review and track findings" },
 enquiries: { icon: Inbox, description: "View and follow up on incoming enquiries" },
};
const groups: { title: string; modules: Module[] }[] = [
 { title: "Website & publishing", modules: ["blogs", "news", "case_studies", "logos", "testimonials", "promotions", "locations", "media"] },
 { title: "Business tools", modules: ["proposals", "reimbursements", "ai_review", "opportunities", "enquiries"] },
];
export function ModuleChoices({ value, onChange, disabled, person }: { value: Module[]; onChange: (value: Module[]) => void; disabled?: boolean; person?: string }) {
 const id = useId();
 return <div className="access-groups">{groups.map(group => {
  const count = group.modules.filter(module => value.includes(module)).length;
  const all = count === group.modules.length;
  return <fieldset key={group.title} className="access-group" disabled={disabled}>
   <legend>{group.title} <span>{count} / {group.modules.length}</span></legend>
   <button type="button" className="access-group-toggle" disabled={disabled} onClick={() => onChange(all ? value.filter(module => !group.modules.includes(module)) : [...new Set([...value, ...group.modules])])}>{all ? "Clear group" : "Select group"}<span className="sr-only">: {group.title}</span></button>
   <div className="access-options">{group.modules.map(module => {
    const Icon = details[module].icon, checked = value.includes(module);
    return <label key={module} htmlFor={`${id}-${module}`} className={`access-option${checked ? " is-selected" : ""}`}>
     <span className="access-option-icon" aria-hidden="true"><Icon size={18} /></span>
     <span className="access-option-copy"><strong>{moduleLabels[module]}</strong><small>{details[module].description}</small></span>
     <input id={`${id}-${module}`} type="checkbox" checked={checked} disabled={disabled} aria-label={person ? `${moduleLabels[module]} for ${person}` : moduleLabels[module]} onChange={event => onChange(event.target.checked ? [...value, module] : value.filter(item => item !== module))} />
    </label>;
   })}</div>
  </fieldset>;
 })}<p className="access-media-note"><Images size={15} aria-hidden="true" /><span>Content editors can choose existing ready images. Add <strong>Media library</strong> access to allow uploads, cropping and image management.</span></p></div>;
}
export function ModuleAccessDialog({ person, initial, onSave, onClose }: { person: { name: string; email: string }; initial: Module[]; onSave: (modules: Module[]) => Promise<void>; onClose: () => void }) {
 const [value, setValue] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState("");
 const cancel = useRef<HTMLButtonElement>(null), locked = useRef(false);
 const returnFocus = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.activeElement as HTMLElement);
 const changed = value.length !== initial.length || value.some(module => !initial.includes(module));
 async function save(event: React.FormEvent) {
  event.preventDefault(); if (locked.current || !changed) return;
  locked.current = true; setBusy(true); setError("");
  try { await onSave(value); onClose(); }
  catch (cause) { setError((cause as Error).message); }
  finally { locked.current = false; setBusy(false); }
 }
 return <Dialog.Root open onOpenChange={open => { if (!open && !locked.current) onClose(); }}><Dialog.Portal>
  <Dialog.Overlay className="access-dialog-backdrop" />
  <Dialog.Content className="studio access-dialog" onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); if (returnFocus.current?.isConnected) returnFocus.current.focus(); }} onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (locked.current) event.preventDefault(); }}>
   <div className="access-dialog-heading"><span className="access-dialog-icon"><ShieldCheck size={22} /></span><div><Dialog.Title>Edit access for {person.name}</Dialog.Title><Dialog.Description>{person.email}</Dialog.Description></div><Dialog.Close asChild><button type="button" className="studio-button small" disabled={busy} aria-label="Close access editor"><X size={18} /></button></Dialog.Close></div>
   <form onSubmit={save}>
    <div className="access-dialog-body"><p className="access-intro">Choose the modules this person can access. Unchecked modules stay private. Approval and finance actions also require a separate assignment in the module settings.</p>{error && <div className="studio-alert" role="alert">{error}</div>}<ModuleChoices value={value} onChange={setValue} disabled={busy} person={person.name} /></div>
    <footer className="access-dialog-footer"><div><strong>{value.length} {value.length === 1 ? "section" : "sections"} selected</strong><p>{value.length ? "Saving signs this person out of existing sessions." : "Only account security remains available."}</p></div><div className="studio-row"><Dialog.Close asChild><button ref={cancel} type="button" className="studio-button" disabled={busy}>Cancel</button></Dialog.Close><button type="submit" className="studio-button primary" disabled={busy || !changed}>{busy ? <span className="studio-spinner" aria-hidden="true" /> : <Check size={16} />}{busy ? "Saving access…" : "Save access"}</button></div></footer>
   </form>
  </Dialog.Content>
 </Dialog.Portal></Dialog.Root>;
}
