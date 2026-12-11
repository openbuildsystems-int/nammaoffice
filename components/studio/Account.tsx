"use client";
import { roles, modules as availableModules, roleLabels, moduleLabels, canManage, type Role, type Module } from "@/lib/studio/permissions";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mail, Search, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import "./Account.css";
import { ModuleChoices, ModuleAccessDialog } from "./ModuleAccess";
import { ModuleHeads } from "./ModuleHeads";
import { useActionDialog } from "@/components/ui/ActionDialog";
import { authClient,request } from "@/lib/studio/client";
import type { Actor } from "@/lib/studio/access";
import { PasswordField } from "./PasswordField";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, PASSWORD_HINT } from "@/lib/studio/password-policy";
export function Security({actor}:{actor:Actor}){
 const[password,setPassword]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[nextPassword,setNextPassword]=useState("");
 const securityLock=useRef(false);
 const[revoking,setRevoking]=useState(false);
 async function change(e:React.FormEvent){e.preventDefault();if(securityLock.current)return;securityLock.current=true;setError("");setNotice("");setBusy(true);try{const r=await authClient.changePassword({currentPassword:password,newPassword:nextPassword,revokeOtherSessions:true});if(r.error)throw new Error(r.error.message);setPassword("");setNextPassword("");setNotice("Password updated. Other sessions were signed out.");}catch(e){setError((e as Error).message);}finally{securityLock.current=false;setBusy(false);}}
 async function revoke(){
  if(securityLock.current)return;
  securityLock.current=true;setError("");setNotice("");setBusy(true);setRevoking(true);
  try{const r=await authClient.revokeOtherSessions();if(r.error)throw new Error(r.error.message||"Could not sign out other sessions. Please try again.");setNotice("All other sessions have been signed out.");}
  catch(cause){setError(cause instanceof TypeError?"Could not reach the server. Check your connection and try again.":cause instanceof Error?cause.message:"Could not sign out other sessions. Please try again.");}
  finally{securityLock.current=false;setBusy(false);setRevoking(false);}
 }
 return <><div className="studio-heading"><div><h1>Account security</h1><p className="studio-muted">Protect your staff account and manage access.</p></div></div>{error&&<div className="studio-alert" role="alert">{error}</div>}{notice&&<div className="studio-alert success" role="status">{notice}</div>}<div className="studio-two"><section className="studio-card"><h2>Your staff account</h2><p className="studio-muted" style={{margin:"12px 0 22px"}}>{actor.email}</p><p>Use your email address and password, or Google sign-in when available. Your administrator manages your role and access.</p><p className="studio-muted" style={{marginTop:16}}>To set a password for an account you use with Google, choose Forgot your password on the sign-in page.</p></section><div className="studio-stack"><section className="studio-card"><h2>Change password</h2><form onSubmit={change} style={{marginTop:20}}><PasswordField label="Current password" name="currentPassword" autoComplete="current-password" required disabled={busy} value={password} onChange={e=>setPassword(e.target.value)}/><PasswordField label="New password" name="newPassword" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} required disabled={busy} value={nextPassword} onChange={e=>setNextPassword(e.target.value)} hint={PASSWORD_HINT}/><button className="studio-button" disabled={busy}>Update password</button></form></section><section className="studio-card"><h2>Other sessions</h2><p className="studio-muted" style={{margin:"12px 0 18px"}}>Sign out of other browsers and devices while keeping this session.</p><button className="studio-button" disabled={busy} onClick={revoke}>{revoking?"Signing out…":"Sign out other sessions"}</button></section></div></div></>;
}
type User = { id: string; name: string; email: string; role: Role; modules: Module[]; disabled: boolean; status: "invited" | "active" | "disabled" };
type Outbox = { kind?: string; to: string; subject: string; url?: string; createdAt: string };
type UserAction = "disable" | "enable" | "role" | "modules" | "revoke" | "reset" | "resend";
const statusLabel = { invited: "Invited", active: "Active", disabled: "Disabled" };
export function Team({ actor }: { actor: Actor }) {
 const { confirm: confirmAction, dialog } = useActionDialog();
 const [editingAccess, setEditingAccess] = useState<User | null>(null);
 const [users, setUsers] = useState<User[]>([]);
 const [loading, setLoading] = useState(true);
 const [loadError, setLoadError] = useState("");
 const [name, setName] = useState("");
 const [email, setEmail] = useState("");
 const [role, setRole] = useState<Role>("member");
 const [granted, setGranted] = useState<Module[]>([]);
 const [query, setQuery] = useState("");
 const [filter, setFilter] = useState<"all" | User["status"]>("all");
 const [error, setError] = useState("");
 const [warning, setWarning] = useState("");
 const [notice, setNotice] = useState("");
 const [inviting, setInviting] = useState(false);
 const [pending, setPending] = useState<{ id: string; action: UserAction } | null>(null);
 const actionLock = useRef(false);
 const [mailBusy, setMailBusy] = useState<"test" | "outbox" | null>(null);
 const [mail, setMail] = useState<Outbox[] | null>(null);
 const [mailInfo, setMailInfo] = useState<{ localMail: boolean; mailProblem?: string | null } | null>(null);
 const load = useCallback(async (initial = false) => {
  if (initial) setLoading(true);
  setLoadError("");
  try { setUsers(await request<User[]>("/api/studio/users")); }
  catch (cause) { setLoadError((cause as Error).message); }
  finally { setLoading(false); }
 }, []);
 useEffect(() => {
  void load(true);
  request<{ localMail: boolean; mailProblem?: string | null }>("/api/studio/status").then(status => setMailInfo({ localMail: status.localMail, mailProblem: status.mailProblem })).catch(() => {});
 }, [load]);
 const clear = () => { setError(""); setWarning(""); setNotice(""); };
 const roleOptions = roles.filter(value => actor.role === "super_admin" || value === "member");
 const activeSuperAdmins = users.filter(user => user.role === "super_admin" && !user.disabled).length;
 const isLastSuper = (user: User) => users.length < 200 && activeSuperAdmins === 1 && user.role === "super_admin" && !user.disabled;
 const visible = users.filter(user => (filter === "all" || user.status === filter) && `${user.name} ${user.email}`.toLowerCase().includes(query.trim().toLowerCase()));

 async function invite(event: React.FormEvent) {
  event.preventDefault(); clear(); setInviting(true);
  const to = email;
  try {
   const result = await request<{ warning?: string; localMail?: boolean; resent?: boolean }>("/api/studio/users", { method: "POST", body: JSON.stringify({ name, email, role, modules: role === "super_admin" ? [] : granted }) });
   if (result.warning) setWarning(result.warning);
   else if (result.resent) setNotice(result.localMail ? "This person was already invited. A new invitation is in Local mail below." : `This person was already invited, so a new invitation was sent to ${to}. Earlier links no longer work.`);
   else setNotice(result.localMail ? "Account created. The invitation is in Local mail below." : `Invitation sent to ${to}. The link works for 7 days.`);
   setName(""); setEmail(""); setGranted([]); setRole("member"); await load();
  } catch (cause) { setError((cause as Error).message); }
  finally { setInviting(false); }
 }
 async function mutate(user: User, kind: UserAction, nextRole?: Role, nextModules?: Module[]) {
  clear(); setPending({ id: user.id, action: kind });
  try {
   const result = await request<{ localMail?: boolean }>("/api/studio/users", { method: "PATCH", body: JSON.stringify({ id: user.id, action: kind, role: nextRole, modules: nextModules }) });
   setNotice(kind === "resend" ? result.localMail ? `A new invitation for ${user.email} is in Local mail.` : `A new invitation was sent to ${user.email}. Earlier links no longer work.` : kind === "reset" ? result.localMail ? `A password link for ${user.email} is in Local mail.` : `A password link was sent to ${user.email}. It works for 1 hour.` : "Account updated.");
   await load();
  } finally { setPending(null); }
 }
 async function action(user: User, kind: UserAction, nextRole?: Role) {
  if (actionLock.current) return;
  actionLock.current = true;
  try {
   if (["disable", "role", "revoke"].includes(kind)) {
    const title = kind === "disable" ? `Disable ${user.name}'s account?` : kind === "role" ? `Change role for ${user.name}?` : `Revoke sessions for ${user.name}?`;
    const description = kind === "disable" ? "This person will be signed out and lose access until an administrator enables their account again." : kind === "role" ? `Their role will change to ${roleLabels[nextRole!]}. Existing sessions will be signed out. Module grants are cleared when a role changes. Assign the required modules after changing the role.` : "This person will be signed out of all browsers and devices. They can sign in again with their current credentials.";
    await confirmAction({ title, description, confirmLabel: kind === "disable" ? "Disable account" : kind === "role" ? "Apply role" : "Revoke sessions", tone: kind === "disable" ? "danger" : "default", onConfirm: () => mutate(user, kind, nextRole) });
   } else await mutate(user, kind, nextRole);
  } catch (cause) { setError((cause as Error).message); }
  finally { actionLock.current = false; }
 }
 async function saveAccess(nextModules: Module[]) {
  if (!editingAccess || actionLock.current) throw new Error("Another account change is still in progress. Please try again.");
  actionLock.current = true;
  try { await mutate(editingAccess, "modules", undefined, nextModules); }
  finally { actionLock.current = false; }
 }
 async function testEmail() {
  clear(); setMailBusy("test");
  try { const result = await request<{ to: string; localMail: boolean }>("/api/studio/mail", { method: "POST" }); setNotice(result.localMail ? "Test email saved to Local mail." : `Test email sent to ${result.to}. Check that inbox, including the spam folder.`); }
  catch (cause) { setError((cause as Error).message); }
  finally { setMailBusy(null); }
 }
 async function showMail() {
  setError(""); setMailBusy("outbox");
  try { setMail(await request<Outbox[]>("/api/studio/mail")); }
  catch (cause) { setError((cause as Error).message); }
  finally { setMailBusy(null); }
 }

 return <div className="team-workspace">
  {dialog}
  {editingAccess && <ModuleAccessDialog key={editingAccess.id} person={editingAccess} initial={editingAccess.modules} onSave={saveAccess} onClose={() => setEditingAccess(null)} />}
  <header className="studio-heading team-heading"><div><p className="team-eyebrow">Workspace administration</p><h1>Team & access</h1><p className="studio-muted">Give every person the access they need to do their work.</p></div><div className="team-heading-actions"><button className="studio-button small" disabled={mailBusy !== null} onClick={testEmail}><Mail size={15} />{mailBusy === "test" ? "Sending…" : "Send test email"}</button>{mailInfo?.localMail === true && <button className="studio-button small" disabled={mailBusy !== null} onClick={showMail}>{mailBusy === "outbox" ? "Loading mail…" : "Local mail"}</button>}</div></header>
  {mailInfo?.mailProblem && <div className="studio-alert" role="alert">{mailInfo.mailProblem}</div>}
  {error && <div className="studio-alert" role="alert">{error}</div>}
  {warning && <div className="studio-alert" role="alert">{warning}</div>}
  {notice && <div className="studio-alert success" role="status"><Check size={16} />{notice}</div>}

  <section className="team-invite-panel" aria-labelledby="team-invite-heading">
   <div className="team-panel-heading"><span className="team-panel-icon"><UserPlus size={18} /></span><div><h2 id="team-invite-heading">Invite a team member</h2><p>Choose their role and the sections they can manage.</p></div></div>
   <form onSubmit={invite} className="team-invite-form">
    <fieldset disabled={inviting} className="team-invite-fields"><label className="studio-field">Full name<input value={name} required minLength={2} maxLength={120} autoComplete="name" placeholder="e.g. Kavya Raman" onChange={event => setName(event.target.value)} /></label><label className="studio-field">Email<input value={email} type="email" required maxLength={200} autoComplete="email" placeholder="name@company.com" onChange={event => setEmail(event.target.value)} /></label><label className="studio-field">Role<span className="team-select"><select value={role} onChange={event => setRole(event.target.value as Role)}>{roleOptions.map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></span></label></fieldset>
    <div className="team-invite-access">{role !== "super_admin" ? <fieldset disabled={inviting}><legend>Module access <span>{role === "admin" ? "Can manage settings within the selected modules" : "Choose only what this person needs"}</span></legend><ModuleChoices value={granted} disabled={inviting} onChange={setGranted} /></fieldset> : <div className="team-full-access"><ShieldCheck size={19} /><div><strong>{roleLabels[role]} access</strong><p>{role === "super_admin" ? "Full access to all modules, team members and administrator roles." : "Can configure and manage only the modules assigned by a super admin."}</p></div></div>}</div>
    <div className="team-invite-footer"><p><strong>{role !== "super_admin" ? `${granted.length} of ${availableModules.length} sections selected` : "All modules included"}</strong><span>{role !== "super_admin" && granted.length === 0 ? "You can assign section access later." : "An email invitation lets them set up their account."}</span></p><button className="studio-button primary" disabled={inviting || pending !== null}><UserPlus size={16} />{inviting ? "Sending invitation…" : "Send invitation"}</button></div>
   </form>
  </section>

  <section className="team-directory" aria-labelledby="team-directory-heading">
   <div className="team-directory-heading"><div><h2 id="team-directory-heading">Team members <span>{loading ? "…" : users.length}</span></h2><p>Role and access changes sign the person out of existing sessions.</p></div><label className="team-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search team members</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name or email" />{query && <button type="button" aria-label="Clear team search" onClick={() => setQuery("")}><X size={15} /></button>}</label></div>
   <div className="team-filter-row" role="group" aria-label="Filter team members">{(["all", "active", "invited", "disabled"] as const).map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "all" ? "All members" : statusLabel[value]}<span>{value === "all" ? users.length : users.filter(user => user.status === value).length}</span></button>)}</div>
   {loadError && <div className="studio-alert team-load-error" role="alert"><span>{loadError}</span><button className="studio-button small" onClick={() => void load(true)}>Try again</button></div>}
   {loading ? <div className="team-loading" role="status" aria-label="Loading team members"><div /><div /><div /><p>Loading team members…</p></div> : visible.length ? <table className="team-table"><thead><tr><th>Team member</th><th>Role</th><th>Section access</th><th>Account actions</th></tr></thead><tbody>{visible.map(user => {
    const manageable = canManage(actor, user);
    const rowBusy = pending?.id === user.id;
    const locked = pending !== null || inviting || !manageable;
    const self = user.id === actor.id;
    const lastSuper = isLastSuper(user);
    const noDisable = !user.disabled && (self || lastSuper);
    return <tr key={user.id} aria-busy={rowBusy}>
     <td className="team-person-cell"><div className="team-person"><span className="team-avatar" aria-hidden="true">{user.name.trim().split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase()}</span><div><div className="team-person-name"><strong>{user.name}</strong>{self && <span className="team-you">You</span>}</div><p className="team-person-email">{user.email}</p><span className={`team-status team-status-${user.status}`}><span />{statusLabel[user.status]}</span></div></div></td>
     <td data-label="Role"><div className="team-select"><select aria-label={`Role for ${user.name}`} value={user.role} disabled={locked || lastSuper} onChange={event => void action(user, "role", event.target.value as Role)}>{roleOptions.map(value => <option key={value} value={value}>{roleLabels[value]}</option>)}</select></div>{lastSuper && <p className="team-control-hint">At least one active super admin is required.</p>}</td>
     <td data-label="Section access">{user.role !== "super_admin" ? <div><div className="team-module-summary">{user.modules.length ? <>{user.modules.slice(0, 3).map(module => <span key={module}>{moduleLabels[module]}</span>)}{user.modules.length > 3 && <span>+{user.modules.length - 3} more</span>}</> : <span className="team-no-access">No modules assigned</span>}</div><button type="button" className="studio-button small team-access-edit" disabled={locked} onClick={() => setEditingAccess(user)}><ShieldCheck size={14} />Edit access</button><p className="team-access-count">{user.modules.length} of {availableModules.length} sections</p></div> : <div className="team-all-modules"><ShieldCheck size={16} /><span>All modules<small>Included with this role</small></span></div>}</td>
     <td className="team-actions-cell" data-label="Account actions"><div className="team-account-actions">{user.status === "invited" && <button className="studio-button small" disabled={locked} onClick={() => void action(user, "resend")}>{rowBusy && pending.action === "resend" ? "Sending…" : "Resend invite"}</button>}{user.status === "active" && <button className="studio-button small" disabled={locked} onClick={() => void action(user, "reset")}>{rowBusy && pending.action === "reset" ? "Sending…" : "Send password link"}</button>}<button className="studio-button small" disabled={locked} onClick={() => void action(user, "revoke")}>{rowBusy && pending.action === "revoke" ? "Revoking…" : "Revoke sessions"}</button><button className={`studio-button small${user.disabled ? "" : " danger"}`} disabled={locked || noDisable} title={noDisable ? self ? "You cannot disable your own account." : "Keep at least one active super admin." : undefined} onClick={() => void action(user, user.disabled ? "enable" : "disable")}>{rowBusy && ["disable", "enable"].includes(pending.action) ? "Updating…" : user.disabled ? "Enable" : "Disable"}</button></div>{rowBusy && <p className="team-row-progress" aria-live="polite">Updating account…</p>}{self && <p className="team-control-hint">Your own account cannot be disabled.</p>}</td>
    </tr>;
   })}</tbody></table> : !loadError && <div className="team-empty"><Users size={26} /><h3>{query || filter !== "all" ? "No matching team members" : "Your team starts here"}</h3><p>{query || filter !== "all" ? "Try a different name, email or account status." : "Invite someone using the form above."}</p>{(query || filter !== "all") && <button className="studio-button small" onClick={() => { setQuery(""); setFilter("all"); }}>Clear filters</button>}</div>}
  </section>
  <ModuleHeads key={actor.id} />
  <div className="team-access-guide"><ShieldCheck size={17} /><p><strong>Super admins</strong> manage administrators. <strong>Admins</strong> manage staff and configure module heads. <strong>Staff</strong> can use their assigned modules. Reimbursements and AI Review are available to all active staff. Assigned proposal heads can review proposals created by other people.</p></div>
  {mail && <section className="studio-card team-mail"><div className="team-panel-heading"><div><h2>Local mail outbox</h2><p>Invitation links work for 7 days; password links work for 1 hour.</p></div><button className="studio-button small" onClick={() => setMail(null)}>Close outbox</button></div><p className="studio-note">These messages are stored on this server only. No email has been sent. Copy a link to share it with the person. This viewer is unavailable when real mail delivery is configured.</p>{mail.length ? mail.map(message => <div className="team-mail-message" key={message.createdAt + message.to + message.subject}><strong>{message.to}</strong><p className="studio-muted">{message.subject} · {new Date(message.createdAt).toLocaleString()}</p>{message.url && <a className="studio-button small" href={message.url} target="_blank" rel="noopener">{message.kind?.startsWith("proposal-") ? "Open proposal" : message.kind === "reimbursement" ? "Open reimbursement" : "Open password link"}</a>}</div>) : <p>No local messages yet.</p>}</section>}
 </div>;
}
