"use client";

import * as React from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, ImageIcon, MapPin, Plus } from "lucide-react";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Textarea } from "./ui/textarea";
import { cn } from "@/lib/utils";
import { Field } from "./proposal-form";
import { NumberInput, integerError, useFormValidation } from "./form-validation";
import { AmenityPicker } from "./amenity-picker";
import { AmenityNotes, LocationAddons } from "./addons";
import { SharedCatalogue } from "./catalogue";
import { SettingsTabs } from "./settings-tabs";
import { priceError, type Addon } from "@/lib/proposal-addons";
import { ModuleHeads } from "../ModuleHeads";
import { GST_ERROR, gstRate } from "@/lib/proposal-pricing";
import {
  DEFAULT_TERMS, EMPTY_LOCATION, LIMITS, PROPOSALS_API, REF_PREFIX_RE, api, errorText, uploadImage,
  type Bootstrap, type CompanyProfile, type LocationConfig, type LocationOut, type Terms,
} from "./types";

const inputCls = "text-base sm:text-sm";
const PARKING_FIELDS = [
  ["bikes_included", "Bike parks included", 100000], ["bike_extra_rate", "Extra bike rate (₹)", 1000000], ["bike_extra_max", "Extra bikes available", 100000],
  ["cars_included", "Car parks included", 100000], ["car_extra_rate", "Extra car rate (₹)", 1000000], ["car_extra_max", "Extra cars available", 100000],
] as const;

const COMPANY_FIELDS: { key: keyof CompanyProfile; label: string; hint?: string }[] = [
  { key: "legal_name", label: "Company name" },
  { key: "brand_name", label: "Brand name (as printed in caps)" },
  { key: "tagline", label: "Tagline" },
  { key: "gstin", label: "GSTIN" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "website", label: "Website" },
  { key: "signatory_name", label: "Signatory name" },
  { key: "signatory_title", label: "Signatory title" },
  { key: "ref_prefix", label: "Reference prefix", hint: "Capitals and digits, e.g. NO gives NO-2026-0001" },
];
const TERM_FIELDS: { key: keyof Terms; label: string }[] = [
  { key: "lock_in", label: "Lock-in period" },
  { key: "agreement_period", label: "Agreement period" },
  { key: "security_deposit", label: "Security deposit" },
  { key: "gst", label: "GST" },
  { key: "payment_terms", label: "Payment terms" },
  { key: "invoice_date", label: "Invoice generation date" },
  { key: "payment_due", label: "Payment due date" },
  { key: "escalation", label: "Yearly escalation" },
];

function lines(s: string): string[] {
  return s.split("\n").map((x) => x.trim()).filter(Boolean);
}

function ImageSlot({ src, label, onUpload, onRemove, has, version }: { src: string; label: string; has: boolean; version: string | null | undefined; onUpload: (f: File) => void; onRemove: () => void }) {
  // Cache-buster from the server's own updated_at, so a replaced image shows
  // the new bytes even though the endpoint allows short caching.
  const bust = encodeURIComponent(version ?? "0");
  const inputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div className="proposal-image-slot flex items-center gap-3 rounded-xl border border-border p-3">
      <div className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
        {has ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${src}?v=${bust}`} alt={label} className="max-h-16 max-w-28 object-contain" />
        ) : (
          <ImageIcon className="size-5 text-muted-foreground" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">PNG, JPEG or WebP, under 2 MB.</div>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUpload(f);
              e.target.value = "";
            }}
          />
          <Button type="button" size="sm" variant="outline" onClick={() => inputRef.current?.click()}>{has ? "Replace" : "Upload"}</Button>
          {has ? <Button type="button" size="sm" variant="ghost" onClick={onRemove}>Remove</Button> : null}
        </div>
      </div>
    </div>
  );
}

function LocationEditor({
  existing,
  catalogue,
  addons,
  defaultTerms,
  onDone,
  onRefresh,
}: {
  existing: LocationOut | null;
  catalogue: string[];
  addons: Addon[];
  defaultTerms: Terms;
  onDone: (changed: boolean) => void;
  onRefresh: () => void;
}) {
  const [name, setName] = React.useState(existing?.name ?? "");
  const [c, setC] = React.useState<LocationConfig>({ ...EMPTY_LOCATION, ...existing?.config, terms: { ...defaultTerms, ...existing?.config.terms } });
  const [active, setActive] = React.useState(existing?.is_active ?? true);
  const [saving, setSaving] = React.useState(false);
  const [addonSaving, setAddonSaving] = React.useState(false);
  type ValidationField = "name" | "short_name" | "address_lines" | "maps_url" | "facilities" | "operational_fit_extra" | "default_seat_rate" | `terms.${keyof Terms}` | `parking.${keyof LocationConfig["parking"]}`;
  const [issue, setIssue] = React.useState<{ message: string; field?: ValidationField } | null>(null);
  const errorId = React.useId();
  const errorRef = React.useRef<HTMLDivElement>(null);
  const fields = React.useRef<Partial<Record<ValidationField, HTMLInputElement | HTMLTextAreaElement | null>>>({});
  const savingRef = React.useRef(false);
  React.useEffect(() => {
    if (!issue) return;
    const target = issue.field ? fields.current[issue.field] : errorRef.current;
    target?.focus({ preventScroll: true });
    (target ?? errorRef.current)?.scrollIntoView({ block: issue.field ? "center" : "start" });
  }, [issue]);
  function invalid(message: string, field?: ValidationField) { setIssue({ message, field }); }
  function fieldProps(field: ValidationField) {
    return {
      ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => { fields.current[field] = element; },
      "aria-invalid": issue?.field === field ? true : undefined,
      "aria-describedby": issue?.field === field ? errorId : undefined,
    };
  }
  function clearFieldIssue(field: ValidationField) { setIssue(current => current?.field === field ? null : current); }
  const [facilitiesText, setFacilitiesText] = React.useState(c.facilities.map((f) => `${f.label}: ${f.value}`).join("\n"));
  const [baseRevision] = React.useState(existing?.revision);
  const [addressText, setAddressText] = React.useState(c.address_lines.join("\n"));
  const [fitText, setFitText] = React.useState(c.operational_fit_extra.join("\n"));

  function setCfg<K extends keyof LocationConfig>(k: K, v: LocationConfig[K]) { setC((p) => ({ ...p, [k]: v })); }
  function setParking(k: keyof LocationConfig["parking"], v: number) { clearFieldIssue(`parking.${k}`); setC((p) => ({ ...p, parking: { ...p.parking, [k]: v } })); }
  function setOps(k: keyof LocationConfig["operations"], v: string) { setC((p) => ({ ...p, operations: { ...p.operations, [k]: v } })); }

  async function save() {
    if (savingRef.current || addonSaving) return;
    if (!name.trim()) { invalid("Enter a display name for this location.", "name"); return; }
    if (c.default_seat_rate != null) {
      const message = integerError(c.default_seat_rate, "Default monthly seat rate", 0, LIMITS.price_per_seat);
      if (message) { invalid(message, "default_seat_rate"); return; }
    }
    if (gstRate(c.terms?.gst ?? "") === null) { invalid(GST_ERROR, "terms.gst"); return; }
    if ((c.addons ?? []).some(a => priceError(a.price_override))) { invalid("Check the addon prices. Use non-negative amounts with at most two decimal places."); return; }
    const config: LocationConfig = {
      ...c,
      address_lines: lines(addressText),
      amenities: c.amenities,
      operational_fit_extra: lines(fitText),
      facilities: lines(facilitiesText).map((l) => {
        const i = l.indexOf(":");
        return i > 0 ? { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : { label: l, value: "" };
      }).filter((f) => f.label && f.value),
    };
    if (!config.short_name.trim()) { invalid("Add a short name for the site.", "short_name"); return; }
    if (!config.address_lines.length) { invalid("Add at least one address line.", "address_lines"); return; }
    if (config.maps_url && !/^https?:\/\//.test(config.maps_url)) { invalid("The maps link must start with http:// or https://.", "maps_url"); return; }
    const badFacility = lines(facilitiesText).find((l) => l.indexOf(":") <= 0 || !l.slice(l.indexOf(":") + 1).trim());
    if (badFacility) { invalid(`Facility lines need "Label: value" (check "${badFacility}").`, "facilities"); return; }
    const over = (Object.entries(LIMITS.lists) as [keyof typeof LIMITS.lists, number][]).find(([k, max]) => (config[k] as unknown[]).length > max);
    if (over) {
      const label = { address_lines: "address lines", operational_fit_extra: "extra operational-fit lines", facilities: "facility lines" }[over[0]];
      invalid(`Use at most ${over[1]} ${label}.`, over[0]); return;
    }
    for (const field of ["address_lines", "operational_fit_extra"] as const) {
      if (config[field].some(line => line.length > 200)) { invalid("Use 200 characters or fewer on each line.", field); return; }
    }
    if (config.facilities.some(facility => facility.label.length > 60 || facility.value.length > 160)) { invalid("Site facilities: Use 60 characters or fewer for each label and 160 for each value.", "facilities"); return; }
    for (const [key, label, max] of PARKING_FIELDS) {
      const message = integerError(config.parking[key], label, 0, max);
      if (message) { invalid(message, `parking.${key}`); return; }
    }
    savingRef.current = true; setSaving(true); setIssue(null);
    try {
      if (existing) {
        await api("PATCH", `/locations/${existing.id}`, { name: name.trim(), config, is_active: active, revision: baseRevision });
      } else {
        await api("POST", "/locations", { name: name.trim(), config });
      }
      toast.success("Location saved.");
      onDone(true);
    } catch (e) {
      invalid(errorText(e));
    } finally {
      savingRef.current = false; setSaving(false);
    }
  }

  return (
    <form className="space-y-5" aria-label="Location details" aria-busy={saving} noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      <button type="button" disabled={saving || addonSaving} onClick={() => onDone(false)} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Locations</button>
      <div className="catalogue-heading"><div><h2>{existing ? name || existing.name : "New location"}</h2><p>Set this site’s included amenities, available extras and prices. Changes apply after you save the location.</p></div></div>
      {issue && <div ref={errorRef} id={errorId} role="alert" tabIndex={-1} className="proposal-inline-error proposal-location-error sticky top-0 z-10">{issue.message}</div>}
      <fieldset disabled={saving || addonSaving} className="min-w-0 space-y-5 border-0 p-0">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Display name" hint="Printed on the cover, e.g. PLA Complex, Trichy" className="sm:col-span-2">
          <Input {...fieldProps("name")} className={inputCls} value={name} onChange={(e) => { setName(e.target.value); clearFieldIssue("name"); }} maxLength={120} required />
        </Field>
        <Field label="Short name" hint="Required, e.g. Trichy"><Input {...fieldProps("short_name")} className={inputCls} value={c.short_name} onChange={(e) => { setCfg("short_name", e.target.value); clearFieldIssue("short_name"); }} maxLength={40} required /></Field>
        <Field label="Google Maps link"><Input {...fieldProps("maps_url")} className={inputCls} value={c.maps_url} onChange={(e) => { setCfg("maps_url", e.target.value); clearFieldIssue("maps_url"); }} placeholder="https://maps.app.goo.gl/…" maxLength={300} /></Field>
        <Field label="Address (one line per line)" className="sm:col-span-2"><Textarea {...fieldProps("address_lines")} className={inputCls} rows={2} value={addressText} onChange={(e) => { setAddressText(e.target.value); clearFieldIssue("address_lines"); }} required /></Field>
        <Field label="Default configuration type"><Input className={inputCls} value={c.configuration_type} onChange={(e) => setCfg("configuration_type", e.target.value)} maxLength={60} /></Field>
        <Field label="Default workstation size"><Input className={inputCls} value={c.workstation_size} onChange={(e) => setCfg("workstation_size", e.target.value)} maxLength={40} /></Field>
        <Field label="Operations label (cover stat)"><Input className={inputCls} value={c.operations.label} onChange={(e) => setOps("label", e.target.value)} maxLength={20} /></Field>
        <Field label="Operations summary"><Input className={inputCls} value={c.operations.summary} onChange={(e) => setOps("summary", e.target.value)} maxLength={60} /></Field>
        <Field label="Operational days"><Input className={inputCls} value={c.operations.days} onChange={(e) => setOps("days", e.target.value)} maxLength={60} /></Field>
        <Field label="Timings"><Input className={inputCls} value={c.operations.hours} onChange={(e) => setOps("hours", e.target.value)} maxLength={40} /></Field>
        <Field label="Included amenities at this location" hint="Included in the seat price and preselected in proposals. Choose from the shared list or add a new amenity." className="sm:col-span-2">
          <AmenityPicker catalogue={catalogue} value={c.amenities} onChange={(next) => setCfg("amenities", next)} canAdd onCatalogueChanged={onRefresh} placeholder="Pick this site's amenities" />
        </Field>
        <AmenityNotes amenities={c.amenities} value={c.amenity_notes ?? {}} onChange={notes => setCfg("amenity_notes", notes)} />
        <LocationAddons catalogue={addons} value={c.addons ?? []} onChange={rows => setCfg("addons", rows)} onCatalogueChanged={onRefresh} onBusyChange={setAddonSaving} />
        <Field label="Site facilities (Label: value, one per line)" hint="UPS capacity, generator backup, lifts, and so on. Printed under Site facilities." className="sm:col-span-2">
          <Textarea {...fieldProps("facilities")} className={inputCls} rows={3} value={facilitiesText} onChange={(e) => { setFacilitiesText(e.target.value); clearFieldIssue("facilities"); }} placeholder={"Power backup: 160 kVA online UPS + 250 kVA DG\nLifts: 2 passenger lifts"} />
        </Field>
        <Field label="Discussion hall allowance"><Input className={inputCls} value={c.discussion_hall_allowance} onChange={(e) => setCfg("discussion_hall_allowance", e.target.value)} maxLength={80} /></Field>
        <Field label="Map caption"><Input className={inputCls} value={c.map_caption} onChange={(e) => setCfg("map_caption", e.target.value)} maxLength={80} /></Field>
        <Field label="Extra operational-fit lines (one per line)" className="sm:col-span-2"><Textarea {...fieldProps("operational_fit_extra")} className={inputCls} rows={2} value={fitText} onChange={(e) => { setFitText(e.target.value); clearFieldIssue("operational_fit_extra"); }} /></Field>
      </div>
      <section className="space-y-4">
        <h3 className="text-sm font-semibold">Location pricing & agreement terms</h3>
        <p className="text-xs text-muted-foreground">Used by default for new proposals at this location. Reduced seat rates appear as a discount in the proposal.</p>
        <Field label="Default monthly seat rate (₹)" hint="Before GST. Leave blank until the standard rate is agreed.">
          <Input {...fieldProps("default_seat_rate")} inputMode="numeric" value={c.default_seat_rate ?? ""} onChange={e => { clearFieldIssue("default_seat_rate"); setCfg("default_seat_rate", e.target.value.trim() ? Number(e.target.value) : null); }} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">{TERM_FIELDS.map(f => <Field key={f.key} label={f.label} hint={f.key === "gst" ? "Start with the percentage, e.g. 18%. Displayed prices include this tax." : undefined}>
          <Input {...fieldProps(`terms.${f.key}`)} value={c.terms?.[f.key] ?? ""} maxLength={LIMITS.terms[f.key]} onChange={e => { clearFieldIssue(`terms.${f.key}`); setCfg("terms", { ...defaultTerms, ...c.terms, [f.key]: e.target.value }); }} />
        </Field>)}</div>
      </section>
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Parking</div>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {PARKING_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}>
              <NumberInput {...fieldProps(`parking.${k}`)} className={inputCls} value={c.parking[k]} onValueChange={value => setParking(k, value)} />
            </Field>
          ))}
        </div>
      </div>
      {existing ? (
        <div className="flex items-center gap-3 rounded-xl border border-border p-3">
          <Switch checked={active} onCheckedChange={setActive} id="loc-active" />
          <label htmlFor="loc-active" className="text-sm">Active (available when creating proposals)</label>
        </div>
      ) : null}
      {existing ? (
        <ImageSlot
          src={`${PROPOSALS_API}/locations/${existing.id}/map`}
          label="Site map image"
          has={existing.has_map}
          version={existing.updated_at}
          onUpload={async (f) => {
            try { await uploadImage(`/locations/${existing.id}/map`, f); toast.success("Map uploaded."); onRefresh(); } catch (e) { invalid(errorText(e)); }
          }}
          onRemove={async () => {
            try { await api("DELETE", `/locations/${existing.id}/map`); toast.success("Map removed."); onRefresh(); } catch (e) { invalid(errorText(e)); }
          }}
        />
      ) : (
        <p className="text-xs text-muted-foreground">Save the location first, then upload its site map.</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save location"}</Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={() => onDone(false)}>Cancel</Button>
      </div>
      </fieldset>
    </form>
  );
}

/** Admin-only: company profile, default terms, logo, and the locations. */
const SETTINGS_TABS = [
  { id: "catalogue", label: "Amenities & addons" },
  { id: "locations", label: "Locations" },
  { id: "company", label: "Company & terms" },
  { id: "review", label: "Review & notifications" },
] as const;
type SettingsTab = typeof SETTINGS_TABS[number]["id"];
function tabFromHash(): SettingsTab {
  if (typeof window === "undefined") return "catalogue";
  const hash = window.location.hash.slice(1);
  return hash === "review-notifications" ? "review" : hash === "locations" || hash === "company" ? hash : "catalogue";
}

export function ProposalSettings({ bootstrap, onChanged }: { bootstrap: Bootstrap; onChanged: () => void }) {
  const [tab, setTab] = React.useState<SettingsTab>(tabFromHash);
  const [search, setSearch] = React.useState("");
  const [editingId, setEditingId] = React.useState<string | "new" | null>(null);
  React.useEffect(() => {
    const read = () => setTab(tabFromHash());
    window.addEventListener("hashchange", read); window.addEventListener("popstate", read);
    return () => { window.removeEventListener("hashchange", read); window.removeEventListener("popstate", read); };
  }, []);
  function selectTab(next: SettingsTab) {
    setTab(next);
    const url = new URL(window.location.href); url.hash = next === "review" ? "review-notifications" : next;
    window.history.replaceState(null, "", url);
  }
  const editing = editingId === "new" ? "new" : bootstrap.locations.find(l => l.id === editingId);
  const locations = bootstrap.locations.filter(l => `${l.name} ${l.config.address_lines.join(" ")}`.toLowerCase().includes(search.toLowerCase().trim()));
  return <div>
    <div hidden={!!editing}>
      <SettingsTabs id="proposal" label="Proposal settings" tabs={SETTINGS_TABS} value={tab} onChange={selectTab} />
      <div role="tabpanel" id="proposal-catalogue-panel" aria-labelledby="proposal-catalogue-tab" hidden={tab !== "catalogue"}><SharedCatalogue bootstrap={bootstrap} onChanged={onChanged} onLocations={() => selectTab("locations")} /></div>
      <div role="tabpanel" id="proposal-locations-panel" aria-labelledby="proposal-locations-tab" hidden={tab !== "locations"}>
        <section className="catalogue-section" aria-label="Proposal locations">
          <div className="catalogue-section-heading"><div><h2>Locations</h2><p>Choose included amenities, enable premium addons and set prices for each site.</p></div><Button type="button" onClick={() => setEditingId("new")}><Plus />Add location</Button></div>
          <div className="catalogue-location-help"><span>Create a service once in the shared catalogue, then select it in any location.</span><Button type="button" variant="ghost" onClick={() => selectTab("catalogue")}>Open shared catalogue<ArrowRight /></Button></div>
          <div className="catalogue-toolbar"><Input type="search" aria-label="Search proposal locations" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search location name or address" /><span>{locations.length} locations</span></div>
          <div className="catalogue-location-list">{locations.map(l => <button key={l.id} type="button" onClick={() => setEditingId(l.id)} className="catalogue-location-row">
            <MapPin aria-hidden="true" /><span><strong>{l.name}</strong><small>{l.config.address_lines.join(", ")}</small><span className="catalogue-location-meta">{l.config.amenities.length} included amenities · {l.config.addons?.length ?? 0} premium addons{!l.is_active && " · Inactive"}{!l.valid && " · Setup incomplete"}</span></span><ArrowRight aria-hidden="true" />
          </button>)}{!locations.length && <p className="catalogue-empty">{bootstrap.locations.length ? "No matching locations. Try another search." : "Add a location to choose its amenities and addon prices."}</p>}</div>
        </section>
      </div>
      <div role="tabpanel" id="proposal-company-panel" aria-labelledby="proposal-company-tab" hidden={tab !== "company"}><CompanySettings bootstrap={bootstrap} onChanged={onChanged} /></div>
      <div role="tabpanel" id="proposal-review-panel" aria-labelledby="proposal-review-tab" hidden={tab !== "review"}>{tab === "review" && <ModuleHeads initialModule="proposals" showModuleSelector={false} />}</div>
    </div>
    {editing && <LocationEditor key={editing === "new" ? "new" : editing.id} existing={editing === "new" ? null : editing} catalogue={bootstrap.settings.amenities} addons={bootstrap.addons ?? []} defaultTerms={{ ...DEFAULT_TERMS, ...bootstrap.settings.terms }} onDone={changed => { setEditingId(null); selectTab("locations"); if (changed) onChanged(); }} onRefresh={onChanged} />}
  </div>;
}

function CompanySettings({ bootstrap, onChanged }: { bootstrap: Bootstrap; onChanged: () => void }) {
  const [baseline, setBaseline] = React.useState({ revision: bootstrap.settings.revision, company: bootstrap.settings.company, terms: bootstrap.settings.terms });
  // Catalogue-only updates advance the revision without discarding company drafts.
  if (baseline.revision < bootstrap.settings.revision && JSON.stringify(baseline.company) === JSON.stringify(bootstrap.settings.company) && JSON.stringify(baseline.terms) === JSON.stringify(bootstrap.settings.terms)) {
    setBaseline({ revision: bootstrap.settings.revision, company: bootstrap.settings.company, terms: bootstrap.settings.terms });
  }
  const [company, setCompany] = React.useState<CompanyProfile>({
    legal_name: "", brand_name: "", tagline: "", gstin: "", phone: "", email: "", website: "",
    signatory_name: "", signatory_title: "", ref_prefix: "NO", validity_days: 30,
    ...bootstrap.settings.company,
  });
  const [terms, setTerms] = React.useState<Terms>({ ...DEFAULT_TERMS, ...bootstrap.settings.terms });
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);
  const validation = useFormValidation();
  async function saveSettings() {
    if (savingRef.current) return;
    if (!company.legal_name.trim()) { validation.invalid("Enter the company name.", "company.legal_name"); return; }
    if (gstRate(terms.gst) === null) { validation.invalid(GST_ERROR, "terms.gst"); return; }
    const validityError = integerError(company.validity_days, "Default validity in days", 1, LIMITS.validity_days);
    if (validityError) { validation.invalid(validityError, "company.validity_days"); return; }
    const prefix = company.ref_prefix.toUpperCase().trim();
    if (!REF_PREFIX_RE.test(prefix)) { validation.invalid("Reference prefix: Use 1 to 6 capital letters or digits, for example NO.", "company.ref_prefix"); return; }
    for (const field of TERM_FIELDS) {
      if (terms[field.key].length > LIMITS.terms[field.key]) { validation.invalid(`${field.label}: Use ${LIMITS.terms[field.key]} characters or fewer.`, `terms.${field.key}`); return; }
    }
    savingRef.current = true; setSaving(true); validation.clear();
    try {
      const saved = await api<{ revision: number; company?: CompanyProfile; terms?: Terms }>("PUT", "/settings", { company: { ...company, ref_prefix: prefix }, terms, revision: baseline.revision });
      setBaseline({ revision: saved.revision, company: saved.company ?? { ...company, ref_prefix: prefix }, terms: saved.terms ?? terms });
      setCompany(current => ({ ...current, ref_prefix: prefix }));
      toast.success("Settings saved.");
      onChanged();
    } catch (e) {
      validation.serverError(e);
    } finally {
      savingRef.current = false; setSaving(false);
    }
  }

  return <fieldset disabled={saving} className="min-w-0 space-y-8 border-0 p-0" aria-busy={saving}>
    {validation.alert}
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold">Company profile</h3>
          <p className="text-xs text-muted-foreground">Printed on every page: signatory, contact line, GST, and the reference prefix.</p>
        </div>
        <ImageSlot
          src={`${PROPOSALS_API}/settings/logo`}
          label="Logo"
          has={bootstrap.settings.has_logo}
          version={bootstrap.settings.updated_at}
          onUpload={async (f) => { try { await uploadImage("/settings/logo", f); toast.success("Logo uploaded."); onChanged(); } catch (e) { validation.serverError(e); } }}
          onRemove={async () => { try { await api("DELETE", "/settings/logo"); toast.success("Logo removed."); onChanged(); } catch (e) { validation.serverError(e); } }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {COMPANY_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              <Input {...validation.field(`company.${f.key}`)} required={f.key === "legal_name" || f.key === "ref_prefix"} className={cn(inputCls, f.key === "ref_prefix" && "uppercase")} value={String(company[f.key] ?? "")} onChange={(e) => { validation.clear(`company.${f.key}`); setCompany((p) => ({ ...p, [f.key]: e.target.value })); }} maxLength={LIMITS.company[f.key]} />
            </Field>
          ))}
          <Field label="Default validity (days)">
            <NumberInput {...validation.field("company.validity_days")} className={inputCls} value={company.validity_days} onValueChange={value => { validation.clear("company.validity_days"); setCompany(p => ({ ...p, validity_days: value })); }} />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold">Default terms</h3>
          <p className="text-xs text-muted-foreground">Prefilled into every new proposal; reps can change them per deal.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {TERM_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <Input {...validation.field(`terms.${f.key}`)} className={inputCls} value={terms[f.key]} onChange={(e) => { validation.clear(`terms.${f.key}`); setTerms((p) => ({ ...p, [f.key]: e.target.value })); }} maxLength={LIMITS.terms[f.key]} />
            </Field>
          ))}
        </div>
        <Button onClick={saveSettings} disabled={saving}>{saving ? "Saving…" : "Save company settings"}</Button>
      </section>
  </fieldset>;
}
