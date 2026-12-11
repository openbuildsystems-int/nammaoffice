"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import useSWR, { SWRConfig, useSWRConfig } from "swr";
import { Toaster, toast } from "sonner";
import { ArrowLeft, ListChecks, Plus, Settings2 } from "lucide-react";

import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import { ProposalList } from "./proposal-list";
import type { FormValue } from "./proposal-form";
import {
  PROPOSALS_API, api, errorText, fetcher,
  todayIso, type Bootstrap, type ProposalDetail as Detail, type VersionOut,
} from "./types";
import "./proposals.css";

function ScreenLoading() {
  return <div className="proposal-loading" role="status" aria-label="Loading proposal workspace"><Skeleton className="h-12 w-full" /><Skeleton className="h-64 w-full" /></div>;
}

// Load the editor and settings only when needed; opening the list stays light.
const ProposalForm = dynamic(() => import("./proposal-form").then((m) => m.ProposalForm), { loading: ScreenLoading });
const ProposalDetail = dynamic(() => import("./proposal-detail").then((m) => m.ProposalDetail), { loading: ScreenLoading });
const ProposalSettings = dynamic(() => import("./proposal-settings").then((m) => m.ProposalSettings), { loading: ScreenLoading });
const SharedCatalogue = dynamic(() => import("./catalogue").then((m) => m.SharedCatalogue), { loading: ScreenLoading });
type Screen = "list" | "new" | "detail" | "settings" | "catalogue";

export function ProposalAgentDashboard({ actorId, agentName, role }: { actorId: string; agentName: string; role: string }) {
  const config = React.useMemo(() => ({ provider: () => new Map() }), []);
  return <SWRConfig key={actorId} value={config}><ProposalWorkspace agentName={agentName} role={role} /></SWRConfig>;
}

function ProposalWorkspace({ agentName, role }: { agentName: string; role: string }) {
  const { data: boot, error, mutate: reload } = useSWR<Bootstrap>(`${PROPOSALS_API}/bootstrap`, fetcher, { revalidateOnFocus: false, dedupingInterval: 30000 });
  const { mutate } = useSWRConfig();
  const [screen, setScreen] = React.useState<Screen>("list");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [freshDetail, setFreshDetail] = React.useState<Detail | undefined>();
  const [regen, setRegen] = React.useState<{ proposalId: string; version: number; value: FormValue; clone?: boolean } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const generating = React.useRef(false);
  const [generationError, setGenerationError] = React.useState("");

  React.useEffect(() => {
    const readRoute = () => {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("proposal");
      const view = params.get("view");
      setFreshDetail(undefined); setRegen(null);
      setOpenId(id);
      setScreen(id ? "detail" : view === "new" ? "new" : view === "catalogue" ? "catalogue" : view === "settings" && (role === "admin" || role === "super_admin") ? "settings" : "list");
    };
    readRoute();
    window.addEventListener("popstate", readRoute);
    return () => window.removeEventListener("popstate", readRoute);
  }, [role]);

  const isAdmin = boot?.me.is_admin ?? (role === "admin" || role === "super_admin");
  function navigate(next: Screen, id?: string, section = "") {
    if (submitting) return;
    setFreshDetail(undefined);
    setScreen(next);
    if (id) setOpenId(id);
    const url = new URL(window.location.href);
    url.hash = section;
    url.searchParams.delete("view");
    if (next === "detail" && id) url.searchParams.set("proposal", id);
    else url.searchParams.delete("proposal");
    if (next === "new" || next === "settings" || next === "catalogue") url.searchParams.set("view", next);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
    document.querySelector(".studio-main")?.scrollTo({ top: 0 });
  }
  function open(id: string) { navigate("detail", id); }
  function startNew() { setGenerationError(""); setRegen(null); navigate("new"); }

  async function generate(v: FormValue) {
    if (generating.current) return;
    generating.current = true; setSubmitting(true); setGenerationError("");
    try {
      const d = regen
        ? await api<Detail>("POST", `/${regen.proposalId}/${regen.clone ? "clone" : "versions"}`, { location_id: v.location_id, inputs: v.inputs, expected_version: regen.version })
        : await api<Detail>("POST", "", v);
      // The create response already contains the detail; avoid another round trip.
      await mutate(`${PROPOSALS_API}/${d.id}`, d, { revalidate: false });
      void mutate((key) => typeof key === "string" && key.startsWith(`${PROPOSALS_API}?`), undefined, { revalidate: true });
      toast.success(`${d.ref_no} v${d.current_version} generated. ${d.permissions.can_decide ? "Review and approve the draft to download the final PDF." : "Sent for approval."}`);
      setRegen(null); setFreshDetail(d); setOpenId(d.id); setScreen("detail");
      const url = new URL(window.location.href); url.searchParams.delete("view"); url.searchParams.set("proposal", d.id); window.history.replaceState(null, "", url);
      document.querySelector(".studio-main")?.scrollTo({ top: 0 });
    } catch (e) { const message = errorText(e); setGenerationError(message); toast.error(message); }
    finally { generating.current = false; setSubmitting(false); }
  }

  function startRegenerate(d: Detail, ver: VersionOut) {
    setGenerationError("");
    setRegen({ proposalId: d.id, version: d.current_version, value: { location_id: d.location_id ?? ver.snapshot.location.id, inputs: ver.inputs, snapshot_location: ver.snapshot.location } });
    navigate("new");
  }

  function startClone(d: Detail, ver: VersionOut) {
    setGenerationError("");
    setRegen({ proposalId: d.id, version: d.current_version, clone: true, value: {
      location_id: d.location_id ?? ver.snapshot.location.id,
      inputs: { ...structuredClone(ver.inputs), proposal_date: todayIso() },
      snapshot_location: ver.snapshot.location,
    } });
    navigate("new");
  }

  const title = screen === "new" ? regen ? regen.clone ? "Clone proposal" : "Edit proposal" : "New proposal" : screen === "settings" ? "Proposal settings" : screen === "catalogue" ? "Amenities & addons" : screen === "detail" ? "Proposal review" : "Proposals";
  const description = screen === "new" ? "Build the offer. Review the numbers. Generate a PDF for approval." : screen === "settings" ? "Manage shared services, location prices, company details and approvals." : screen === "catalogue" ? "Manage the common services and default prices used across locations." : screen === "detail" ? "Review the document, track revisions and manage approval." : "From the first offer to the final approved document.";

  return (
    <div className="proposal-workspace">
      <Toaster richColors position="top-right" />
      <header className="proposal-page-heading">
        <div>
          <p className="proposal-eyebrow">{agentName}</p>
          <h1>{title}</h1>
          <p className="proposal-page-description">{description}</p>
        </div>
        <div className="proposal-heading-actions">
          {screen !== "list" ? <Button variant="outline" onClick={() => navigate("list")} disabled={submitting}><ArrowLeft /> All proposals</Button> : null}
          {screen === "list" ? <Button variant="outline" onClick={() => navigate("catalogue")}><ListChecks /> Amenities & addons</Button> : null}
          {screen === "list" && isAdmin ? <Button variant="outline" onClick={() => navigate("settings")}><Settings2 /> Settings</Button> : null}
          {screen === "list" || screen === "settings" || screen === "catalogue" ? <Button onClick={startNew}><Plus /> New proposal</Button> : null}
        </div>
      </header>

      {/* List and bootstrap load in parallel; locations never block the inbox. */}
      {screen === "list" ? <ProposalList onOpen={open} onNew={startNew} /> : error ? (
        <div className="proposal-error" role="alert"><p>{errorText(error)}</p><Button variant="outline" onClick={() => void reload()}>Try again</Button></div>
      ) : !boot ? <ScreenLoading /> : screen === "new" ? (
        !boot.settings.configured || !boot.locations.some((l) => l.is_active && l.valid) ? (
          <div className="proposal-empty"><h2>Finish setting up proposals</h2><p>{isAdmin ? "Add your company details and an active location before creating a proposal." : "Ask an administrator to add the company details and an active location."}</p>{isAdmin ? <Button onClick={() => navigate("settings")}>Open settings</Button> : null}</div>
        ) : <>{generationError && <div className="proposal-inline-error proposal-generation-error" role="alert"><p>{generationError}</p>{isAdmin && /reviewer|(?:module|proposal) head|approver/i.test(generationError) && <a href="/admin/proposals?view=settings#review-notifications" target="_blank" rel="noreferrer">Configure module heads<span className="sr-only"> (opens in a new tab)</span></a>}</div>}{regen?.clone && <div className="proposal-approval-note">This creates a new reference and starts a fresh approval. The original proposal, its approval and PDF stay unchanged.</div>}<ProposalForm key={regen ? `${regen.clone ? "clone" : "edit"}-${regen.proposalId}` : "new"} bootstrap={boot} initial={regen?.value ?? null} submitLabel={isAdmin ? regen && !regen.clone ? "Regenerate draft" : "Generate draft" : regen && !regen.clone ? "Regenerate & send for approval" : "Generate & send for approval"} submitting={submitting} onSubmit={generate} onCancel={() => { if (regen) { const id = regen.proposalId; setRegen(null); open(id); } else navigate("list"); }} onCatalogueChanged={() => void reload()} /></>
      ) : screen === "detail" && openId ? (
        <ProposalDetail key={openId} id={openId} initialData={freshDetail} bootstrap={boot} onBack={() => navigate("list")} onRegenerate={startRegenerate} onClone={startClone} />
      ) : screen === "settings" && isAdmin ? <div className="proposal-settings-panel"><ProposalSettings bootstrap={boot} onChanged={() => void reload()} /></div> : screen === "catalogue" ? <div className="proposal-settings-panel"><SharedCatalogue bootstrap={boot} onChanged={() => void reload()} onLocations={isAdmin ? () => navigate("settings", undefined, "locations") : undefined} /></div> : null}
    </div>
  );
}
