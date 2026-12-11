"use client";

import * as React from "react";
import useSWR from "swr";
import { ArrowUpRight, FileText, Search, X } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import { proposalPricing } from "@/lib/proposal-pricing";
import { cn } from "@/lib/utils";
import { PROPOSALS_API, STATUS_META, fetcher, inr, type ProposalOut, type ProposalStatus } from "./types";

const FILTERS: { key: "" | ProposalStatus; label: string }[] = [
  { key: "", label: "All active" }, { key: "pending_approval", label: "Awaiting approval" },
  { key: "approved", label: "Approved" }, { key: "rejected", label: "Needs changes" }, { key: "archived", label: "Archived" },
];

export function StatusBadge({ status }: { status: ProposalStatus }) {
  return <span className={cn("proposal-status", `proposal-status-${status}`)}><span aria-hidden="true" />{STATUS_META[status].label}</span>;
}

export function ProposalList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [filter, setFilter] = React.useState<"" | ProposalStatus>("");
  const [q, setQ] = React.useState("");
  const [query, setQuery] = React.useState("");
  React.useEffect(() => { const timer = setTimeout(() => setQuery(q.trim()), 250); return () => clearTimeout(timer); }, [q]);
  const params = new URLSearchParams();
  if (filter) params.set("status", filter);
  if (query) params.set("q", query);
  const { data, error, isLoading, isValidating, mutate } = useSWR<ProposalOut[]>(`${PROPOSALS_API}?${params}`, fetcher, { keepPreviousData: true, dedupingInterval: 15000, revalidateOnFocus: false });
  const filtering = q.trim() !== query || isValidating;
  const pending = data?.filter((p) => p.status === "pending_approval").length ?? 0;
  const approved = data?.filter((p) => p.status === "approved").length ?? 0;
  const rejected = data?.filter((p) => p.status === "rejected").length ?? 0;
  const showOverview = !filter && !query;

  return (
    <section className="proposal-inbox" aria-label="Proposal list">
      {showOverview ? <div className="proposal-overview">
        <div className="proposal-overview-intro"><span className="proposal-overview-number">{data ? data.length : "—"}</span><div><strong>Active proposals</strong><span>Your current pipeline</span></div></div>
        <button type="button" onClick={() => setFilter("pending_approval")}><span className="proposal-count-dot pending" /><span>Awaiting approval</span><strong>{data ? pending : "—"}</strong><ArrowUpRight /></button>
        <button type="button" onClick={() => setFilter("approved")}><span className="proposal-count-dot approved" /><span>Approved</span><strong>{data ? approved : "—"}</strong><ArrowUpRight /></button>
        <button type="button" onClick={() => setFilter("rejected")}><span className="proposal-count-dot rejected" /><span>Needs changes</span><strong>{data ? rejected : "—"}</strong><ArrowUpRight /></button>
      </div> : null}

      <div className="proposal-list-panel">
        <div className="proposal-list-toolbar">
          <div className="proposal-filter-tabs" role="group" aria-label="Filter by proposal status">{FILTERS.map((f) => <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</button>)}</div>
          <div className="proposal-search"><Search aria-hidden="true" /><Input aria-label="Search proposals" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client or reference" />{q ? <button type="button" onClick={() => setQ("")} aria-label="Clear search"><X /></button> : null}</div>
        </div>
        <div className="proposal-list-caption" aria-live="polite"><span>{isLoading ? "Loading proposals…" : `${data?.length ?? 0} ${filter === "archived" ? "archived " : ""}proposal${data?.length === 1 ? "" : "s"}`}{query ? ` matching “${query}”` : ""}</span><span>{filtering && data ? "Updating…" : "Most recently updated first"}</span></div>
        {error ? <div className="proposal-error" role="alert"><p>We couldn’t load the proposals. Please try again.</p><Button variant="outline" onClick={() => void mutate()}>Try again</Button></div> : isLoading && !data ? <div className="proposal-loading" role="status" aria-label="Loading proposals">{[0,1,2,3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div> : !data?.length ? (
          <div className="proposal-empty"><span className="proposal-empty-icon"><FileText /></span><h2>{q || filter ? "No matching proposals" : "Your next proposal starts here"}</h2><p>{q || filter ? "Try another client, reference or status." : "Add the client and workspace details to create your first offer."}</p>{q || filter ? <Button variant="outline" onClick={() => { setQ(""); setFilter(""); }}>Clear filters</Button> : <Button onClick={onNew}>New proposal</Button>}</div>
        ) : (
          <div className="proposal-table-wrap" aria-busy={filtering}>
            <table className="proposal-table"><thead><tr><th scope="col">Client & proposal</th><th scope="col">Workspace</th><th scope="col">Status</th><th scope="col">Updated</th><th scope="col"><span className="sr-only">Open proposal</span></th></tr></thead>
              <tbody>{data.map((p) => {
                const sample = p.client_name.startsWith("SAMPLE · ");
                const client = sample ? p.client_name.slice(9) : p.client_name;
                return <tr key={p.id} onClick={() => onOpen(p.id)}>
                  <td><div className="proposal-client-cell"><span className="proposal-document-icon" aria-hidden="true"><FileText /></span><div><button className="proposal-client-link" type="button" onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>{client}</button><div className="proposal-row-meta"><span>{p.ref_no}</span><span>v{p.current_version}</span>{sample ? <span className="proposal-sample-label">Sample</span> : null}</div><div className="proposal-mobile-commercials"><span>{p.location_name ?? "Location unavailable"}</span>{p.seat_count != null ? <span>{p.seat_count} seats{p.price_per_seat != null ? ` · ${inr(proposalPricing(p.seat_count, p.price_per_seat, null, p.gst ?? "18%", p.addons).total)} / mo · inclusive of GST` : ""}</span> : null}</div></div></div></td>
                  <td><span className="proposal-location-name">{p.location_name ?? "Location unavailable"}</span>{p.seat_count != null ? <span className="proposal-cell-secondary">{p.seat_count} seats{p.price_per_seat != null ? ` · ${inr(proposalPricing(p.seat_count, p.price_per_seat, null, p.gst ?? "18%", p.addons).total)} / mo · inclusive of GST` : ""}</span> : null}</td>
                  <td><StatusBadge status={p.status} /></td>
                  <td className="proposal-updated">{p.updated_at ? <time dateTime={p.updated_at}>{new Date(p.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}<span>{new Date(p.updated_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span></time> : "—"}</td>
                  <td><ArrowUpRight className="proposal-row-arrow" aria-hidden="true" /></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
