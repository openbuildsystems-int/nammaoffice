"use client";

import * as React from "react";
import { ArrowRight, Check, FileText, MapPin, Plus, Trash2 } from "lucide-react";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { cn } from "@/lib/utils";
import { AmenityPicker } from "./amenity-picker";
import { LocationPicker } from "./location-picker";
import { AmenityNotes, ProposalAddons } from "./addons";
import { previewAddons, priceError, quantityError } from "@/lib/proposal-addons";
import { GST_ERROR, gstRate, proposalPricing } from "@/lib/proposal-pricing";
import { NumberInput, integerError, useFormValidation } from "./form-validation";
import {
  DEFAULT_TERMS, LIMITS, inr, todayIso,
  type Bootstrap, type LocationOut, type ProposalInputs, type RequirementRow, type SnapshotLocation, type Terms,
} from "./types";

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

export type FormValue = { location_id: string; inputs: ProposalInputs; snapshot_location?: SnapshotLocation };

function fromLocation(loc: Pick<LocationOut, "config"> | undefined, terms: Terms, seats = 0): ProposalInputs {
  return {
    client_name: "",
    client_descriptor: "",
    seat_count: seats,
    price_per_seat: loc?.config.default_seat_rate ?? 0,
    configuration_type: loc?.config.configuration_type ?? "Managed office",
    workstation_size: loc?.config.workstation_size ?? "4 ft × 2 ft",
    operations: loc ? { ...loc.config.operations } : null,
    amenities: loc ? [...loc.config.amenities] : [],
    amenity_notes: { ...loc?.config.amenity_notes },
    addons: [],
    terms: { ...terms, ...loc?.config.terms },
    requirements: [{ requirement: "Workstations", proposed: "", seat_equivalent: seats }],
    proposal_date: todayIso(),
    validity_days: 30,
  };
}

export function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <div className={cn("proposal-field space-y-1.5", className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label>
      {React.Children.map(children, (child, i) => i === 0 && React.isValidElement<{ id?: string }>(child) ? React.cloneElement(child, { id }) : child)}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const inputCls = "text-base sm:text-sm";

/**
 * The intake form. Everything typed here is the per-deal input; the location
 * facts and company settings come from the admin screens and are shown
 * read-only. Submitting generates a version; there is no separate save.
 */
export function ProposalForm({
  bootstrap,
  initial,
  submitLabel,
  submitting,
  onSubmit,
  onCancel,
  onCatalogueChanged,
}: {
  bootstrap: Bootstrap;
  initial?: FormValue | null;
  submitLabel: string;
  submitting: boolean;
  onSubmit: (v: FormValue) => void;
  onCancel?: () => void;
  onCatalogueChanged?: () => void;
}) {
  const active = bootstrap.locations.filter((l) => l.is_active && l.valid);
  // A proposal being regenerated may sit on a location that has since been
  // switched off; keep it visible (marked) so the form does not silently
  // jump to another site. The backend still refuses to generate on it.
  // Members are only sent active locations, so a regenerate on a site that
  // was switched off falls back to the version's own snapshot of it.
  const initialLoc: LocationOut | undefined = initial
    ? bootstrap.locations.find((l) => l.id === initial.location_id) ??
      (initial.snapshot_location
        ? { ...initial.snapshot_location, valid: true, has_map: false, is_active: false, updated_at: null, revision: 1 }
        : undefined)
    : undefined;
  const locations = initialLoc && !active.some((l) => l.id === initialLoc.id) ? [initialLoc, ...active] : active;
  const terms = { ...DEFAULT_TERMS, ...bootstrap.settings.terms };
  const [locationId, setLocationId] = React.useState<string>(initial?.location_id ?? active[0]?.id ?? "");
  const loc = locations.find((l) => l.id === locationId);
  const locInactive = !loc || !(loc.is_active && loc.valid);
  const [v, setV] = React.useState<ProposalInputs>(() => {
    if (initial) {
      const initLoc = bootstrap.locations.find((l) => l.id === initial.location_id) ?? initial.snapshot_location;
      return {
        ...fromLocation(initLoc, terms),
        ...initial.inputs,
        // Older versions carried no selection of their own: show the site's list.
        amenities: initial.inputs.amenities ?? [...(initLoc?.config.amenities ?? [])],
        // An existing offer retains its actual quoted rates when cloned or revised.
        // The rep may explicitly reset a row to today's location price.
        addons: (initial.inputs.addons ?? []).map(a => ({ ...a, price_override: a.quote?.unit_price ?? a.price_override })),
        amenity_notes: { ...(initial.inputs.amenity_notes ?? initial.snapshot_location?.config.amenity_notes ?? {}) },
        terms: { ...terms, ...initial.inputs.terms },
      };
    }
    const first = bootstrap.locations.find((l) => l.id === (active[0]?.id ?? ""));
    const base = fromLocation(first, terms);
    base.validity_days = bootstrap.settings.company.validity_days ?? 30;
    return base;
  });

  const validation = useFormValidation();

  function set<K extends keyof ProposalInputs>(k: K, val: ProposalInputs[K]) {
    validation.clear(k);
    setV((p) => ({ ...p, [k]: val }));
  }
  function setTerm(k: keyof Terms, val: string) {
    validation.clear(`terms.${k}`);
    setV((p) => ({ ...p, terms: { ...p.terms, [k]: val } }));
  }
  function setOps(k: "label" | "summary" | "days" | "hours", val: string) {
    validation.clear(`operations.${k}`);
    setV((p) => ({ ...p, operations: { ...(p.operations ?? { label: "", summary: "", days: "", hours: "" }), [k]: val } }));
  }
  function setRow(i: number, patch: Partial<RequirementRow>) {
    for (const key of Object.keys(patch)) validation.clear(`requirements.${i}.${key}`);
    setV((p) => ({ ...p, requirements: p.requirements.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  }
  function pickLocation(id: string) {
    validation.clear("location_id");
    setLocationId(id);
    const l = bootstrap.locations.find((x) => x.id === id);
    if (!l) return;
    // Site defaults follow the location; the user can still edit them.
    setV((p) => ({
      ...p,
      configuration_type: l.config.configuration_type,
      workstation_size: l.config.workstation_size,
      operations: { ...l.config.operations },
      amenities: [...l.config.amenities],
      amenity_notes: { ...l.config.amenity_notes },
      addons: [],
      price_per_seat: l.config.default_seat_rate ?? 0,
      terms: { ...terms, ...l.config.terms },
    }));
  }
  function setSeats(n: number) {
    validation.clear("seat_count");
    setV((p) => {
      const reqs = p.requirements.length === 1 ? [{ ...p.requirements[0], seat_equivalent: n }] : p.requirements;
      return { ...p, seat_count: n, requirements: reqs };
    });
  }

  const seatSum = v.requirements.reduce((a, r) => a + (Number(r.seat_equivalent) || 0), 0);
  const seatsOk = seatSum === v.seat_count && v.seat_count > 0;
  const resolvedAddons = previewAddons(v.addons ?? [], bootstrap.addons ?? [], loc?.config.addons ?? []);
  const pricing = proposalPricing(v.seat_count, v.price_per_seat, loc?.config.default_seat_rate, v.terms.gst, resolvedAddons);
  const total = !integerError(v.seat_count, "", 1, LIMITS.seat_count) && !integerError(v.price_per_seat, "", 0, LIMITS.price_per_seat) ? pricing.total : NaN;
  function validate(): boolean {
    const fail = (message: string, field: string) => { validation.invalid(message, field); return false; };
    if (!v.client_name.trim()) return fail("Enter the client’s company name.", "client_name");
    if (!locationId || locInactive) return fail("Choose an active, complete location.", "location_id");
    if (gstRate(v.terms.gst) === null) return fail(GST_ERROR, "terms.gst");
    for (const addon of resolvedAddons) {
      const issue = priceError(addon.price_override) || quantityError(addon.quantity);
      if (issue) return fail(issue, "addons");
      if (!addon.quote) return fail("Every selected addon must be available here and have a price. Enter 0 for complimentary services.", "addons");
      if ((v.amenities ?? []).some(a => a.normalize("NFKC").trim().toLowerCase() === addon.quote!.name.normalize("NFKC").trim().toLowerCase())) {
        return fail(`${addon.quote.name} is also listed as included. Remove the duplicate inclusion or choose a specific premium service.`, "addons");
      }
    }
    for (const [field, label, min, max] of [
      ["seat_count", "Seat count", 1, LIMITS.seat_count],
      ["price_per_seat", "Monthly cost per seat", 0, LIMITS.price_per_seat],
      ["validity_days", "Validity in days", 1, LIMITS.validity_days],
    ] as const) {
      const message = integerError(v[field], label, min, max);
      if (message) return fail(message, field);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.proposal_date) || !Number.isFinite(Date.parse(v.proposal_date))) return fail("Choose a valid proposal date.", "proposal_date");
    for (let i = 0; i < v.requirements.length; i++) {
      const row = v.requirements[i];
      if (!row.requirement.trim()) return fail(`Enter a requirement for row ${i + 1}.`, `requirements.${i}.requirement`);
      const message = integerError(row.seat_equivalent, `Seat equivalent (row ${i + 1})`, 0, LIMITS.seat_count);
      if (message) return fail(message, `requirements.${i}.seat_equivalent`);
    }
    if (!seatsOk) return fail("The seat equivalents must add up to the proposed seat count.", "requirements.0.seat_equivalent");
    // Saved versions may predate today's limits; reveal the affected disclosure.
    for (const field of TERM_FIELDS) {
      if (v.terms[field.key].length > LIMITS.terms[field.key]) return fail(`${field.label}: Use ${LIMITS.terms[field.key]} characters or fewer.`, `terms.${field.key}`);
    }
    validation.clear();
    return true;
  }

  return (
    <form
      className="proposal-editor" aria-label="Proposal details" aria-busy={submitting} noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (submitting || !validate()) return;
        onSubmit({
          location_id: locationId,
          inputs: {
            ...v,
            addons: resolvedAddons,
            client_name: v.client_name.trim(),
            client_descriptor: v.client_descriptor.trim(),
            requirements: v.requirements.map((r) => ({ ...r, requirement: r.requirement.trim(), proposed: r.proposed.trim(), seat_equivalent: r.seat_equivalent })),
          },
        });
      }}
    >
      <fieldset className="proposal-editor-fields" disabled={submitting}>
        {validation.alert}
        <section className="proposal-form-section" id="proposal-client">
          <div className="proposal-section-heading"><span>01</span><div><h2>Client & workspace</h2><p>Who is the proposal for, and where will they work?</p></div></div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Client name" className="sm:col-span-2">
              <Input {...validation.field("client_name")} className={inputCls} value={v.client_name} onChange={(e) => set("client_name", e.target.value)} placeholder="Enter the client’s company name" required maxLength={120} />
            </Field>
            <Field label="Client descriptor" hint="Optional · A short description, such as Engineering company">
              <Input {...validation.field("client_descriptor")} className={inputCls} value={v.client_descriptor} onChange={(e) => set("client_descriptor", e.target.value)} maxLength={80} />
            </Field>
            <Field label="Location">
              <LocationPicker {...validation.field("location_id")} locations={locations} value={locationId} onChange={pickLocation} />
              {locInactive ? (
                <p className="text-xs text-amber-700">This location is switched off or incomplete. Pick another site or ask an admin to reactivate it.</p>
              ) : null}
            </Field>
            <Field label="Configuration type">
              <Input {...validation.field("configuration_type")} className={inputCls} value={v.configuration_type} onChange={(e) => set("configuration_type", e.target.value)} maxLength={60} />
            </Field>
            <Field label="Workstation size">
              <Input {...validation.field("workstation_size")} className={inputCls} value={v.workstation_size} onChange={(e) => set("workstation_size", e.target.value)} maxLength={40} />
            </Field>
          </div>
        </section>

        <section className="proposal-form-section" id="proposal-commercials">
          <div className="proposal-section-heading"><span>02</span><div><h2>Pricing & dates</h2><p>Set the monthly offer and its validity.</p></div></div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Seat count">
              <NumberInput {...validation.field("seat_count")} className={inputCls} value={v.seat_count} onValueChange={setSeats} required />
            </Field>
            <Field label="Monthly cost per seat (₹)" hint={`Before GST${loc?.config.default_seat_rate != null ? ` · Location default: ${inr(loc.config.default_seat_rate)}` : " · No default rate set for this location"}`}>
              <NumberInput {...validation.field("price_per_seat")} className={inputCls} value={v.price_per_seat} onValueChange={value => set("price_per_seat", value)} required />
            </Field>
            <Field label="Total monthly (computed)">
              <div className="flex h-9 items-center rounded-md border border-border bg-muted/40 px-3 text-sm font-semibold">
                {Number.isFinite(total) ? inr(total) : "—"}
              </div>
              <p className="text-xs text-muted-foreground">Inclusive of {pricing.rate ?? "—"}% GST</p>
            </Field>
            <Field label="Proposal date">
              <Input {...validation.field("proposal_date")} className={inputCls} type="date" value={v.proposal_date} onChange={(e) => set("proposal_date", e.target.value)} required />
            </Field>
            <Field label="Valid for (days)">
              <NumberInput {...validation.field("validity_days")} className={inputCls} value={v.validity_days} onValueChange={value => set("validity_days", value)} required />
            </Field>
          </div>
          {pricing.discountPercent > 0 && <p className="mt-3 text-sm text-emerald-700" role="status">Discount: {inr(pricing.discountPerSeat)} per seat / month ({pricing.discountPercent}%) · {inr(pricing.discountMonthly)} total monthly saving, inclusive of GST.</p>}
          <details className="proposal-form-disclosure"><summary>Operating hours <span>Prefilled from this workspace</span></summary><div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Operations label" hint="Cover stat, e.g. 24 × 6">
              <Input className={inputCls} value={v.operations?.label ?? ""} onChange={(e) => setOps("label", e.target.value)} maxLength={20} />
            </Field>
            <Field label="Operations summary">
              <Input className={inputCls} value={v.operations?.summary ?? ""} onChange={(e) => setOps("summary", e.target.value)} maxLength={60} />
            </Field>
            <Field label="Operational days">
              <Input className={inputCls} value={v.operations?.days ?? ""} onChange={(e) => setOps("days", e.target.value)} maxLength={60} />
            </Field>
            <Field label="Timings">
              <Input className={inputCls} value={v.operations?.hours ?? ""} onChange={(e) => setOps("hours", e.target.value)} maxLength={40} />
            </Field>
          </div></details>
        </section>

        <section className="proposal-form-section" id="proposal-requirements">
          <div className="flex items-start justify-between gap-3">
            <div>
            <div className="proposal-section-heading"><span>03</span><div><h2>Space requirements</h2><p>Record the workspace configuration and check that the seat count matches.</p></div></div>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => set("requirements", [...v.requirements, { requirement: "", proposed: "", seat_equivalent: 0 }])} disabled={v.requirements.length >= 30}>
              <Plus className="size-4" /> Row
            </Button>
          </div>
          <div className="mt-4 space-y-2">
            <div className="hidden grid-cols-[1fr_1.4fr_110px_40px] gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:grid">
              <span>Requirement</span><span>Proposed configuration</span><span>Seat equiv.</span><span />
            </div>
            {v.requirements.map((r, i) => (
              <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_1.4fr_110px_40px] sm:border-0 sm:p-0">
                <Input {...validation.field(`requirements.${i}.requirement`)} aria-label={`Requirement ${i + 1}`} className={inputCls} value={r.requirement} onChange={(e) => setRow(i, { requirement: e.target.value })} placeholder="Workstations" maxLength={80} required />
                <Input aria-label={`Proposed configuration ${i + 1}`} className={inputCls} value={r.proposed} onChange={(e) => setRow(i, { proposed: e.target.value })} placeholder={`${v.seat_count || 10} workstations`} maxLength={140} />
                <NumberInput {...validation.field(`requirements.${i}.seat_equivalent`)} aria-label={`Seat equivalent ${i + 1}`} className={inputCls} value={r.seat_equivalent} onValueChange={value => setRow(i, { seat_equivalent: value })} />
                <Button type="button" variant="ghost" size="icon" className="size-9" onClick={() => set("requirements", v.requirements.filter((_, j) => j !== i))} disabled={v.requirements.length <= 1} aria-label="Remove row">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
          <p className={cn("mt-3 text-xs", seatsOk ? "text-emerald-700" : "text-rose-700")}>
            Seat equivalents add up to {seatSum} of {v.seat_count || 0} seats{seatsOk ? "." : ". Adjust the rows before generating."}
          </p>
        </section>

        <ProposalAddons catalogue={bootstrap.addons ?? []} available={loc?.config.addons ?? []} value={v.addons ?? []} onChange={rows => set("addons", rows)} gst={v.terms.gst} />

        <details className="proposal-form-section proposal-optional-section">
          <summary><div><h2>Amenities</h2><p>{(v.amenities ?? []).length} selected · Customize the workspace inclusions</p></div><Plus className="size-4" /></summary>
          <p className="text-xs text-muted-foreground">
            Prefilled with the location&apos;s standard list. All selected amenities appear in the proposal, with extra pages as needed.
            {" Type a new one to add it to the shared catalogue."}
          </p>
          <div className="mt-3">
            <AmenityPicker
              catalogue={bootstrap.settings.amenities}
              value={v.amenities ?? []}
              onChange={(next) => set("amenities", next)}
              canAdd
              onCatalogueChanged={() => onCatalogueChanged?.()}
            />
            <AmenityNotes amenities={v.amenities ?? []} value={v.amenity_notes ?? {}} onChange={notes => set("amenity_notes", notes)} />
          </div>
        </details>

        <details className="proposal-form-section proposal-optional-section">
          <summary><div><h2>Terms & conditions</h2><p>Workspace defaults applied · Adjust for this client</p></div><Plus className="size-4" /></summary>
          <p className="text-xs text-muted-foreground">Prefilled from this location, with company defaults for locations that have no terms yet. GST must start with a percentage, such as 18%.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {TERM_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <Input {...validation.field(`terms.${f.key}`)} className={inputCls} value={v.terms[f.key]} onChange={(e) => setTerm(f.key, e.target.value)} maxLength={LIMITS.terms[f.key]} />
              </Field>
            ))}
          </div>
        </details>

      </fieldset>

      <aside className="proposal-editor-summary">
        <section className="proposal-summary-card">
          <div className="proposal-summary-title"><FileText className="size-4" /><h2>Proposal summary</h2></div>
          <p className="proposal-summary-client">{v.client_name.trim() || "Your client’s proposal"}</p>
          <p className="proposal-summary-location"><MapPin className="size-3.5" />{loc?.name ?? "Choose a workspace"}</p>
          <div className="proposal-price-summary"><span>Total monthly cost</span><strong>{Number.isFinite(total) ? inr(total) : "—"}</strong><span>Inclusive of {pricing.rate ?? "—"}% GST</span><span>{v.seat_count || 0} seats · {inr(pricing.seat)} per seat</span>{pricing.discountPercent > 0 && <span>Discount: {inr(pricing.discountMonthly)} / month ({pricing.discountPercent}%)</span>}{resolvedAddons.length > 0 && <><span>Workspace: {inr(pricing.workspace)} / month</span><span>Monthly addons: {inr(pricing.monthlyAddons)}</span>{resolvedAddons.some(a => a.quote?.billing_period === "one_time") && <span>One-time charges: {inr(pricing.oneTime)}</span>}{resolvedAddons.some(a => a.quote?.billing_period === "usage") && <span>Estimated usage: {inr(pricing.usage)} · billed separately</span>}</>}</div>
          <dl className="proposal-summary-facts">
            <div><dt>Configuration</dt><dd>{v.configuration_type || "—"}</dd></div>
            <div><dt>Valid for</dt><dd>{Number.isFinite(v.validity_days) ? v.validity_days : "—"} days</dd></div>
            <div><dt>Lock-in</dt><dd>{v.terms.lock_in || "—"}</dd></div>
            <div><dt>Security deposit</dt><dd>{v.terms.security_deposit || "—"}</dd></div>
            <div><dt>Amenities</dt><dd>{(v.amenities ?? []).length} included</dd></div>
            <div><dt>Premium addons</dt><dd>{resolvedAddons.length} selected</dd></div>
          </dl>
          <div className="proposal-checklist" aria-label="Proposal readiness">
            {[{label:"Client and workspace", complete: !!v.client_name.trim() && !locInactive}, {label:"Seats and monthly price", complete: !integerError(v.seat_count, "", 1, LIMITS.seat_count) && !integerError(v.price_per_seat, "", 0, LIMITS.price_per_seat)}, {label:"Seat requirements match", complete: seatsOk}].map((item) => <div key={item.label} data-complete={item.complete}><span>{item.complete ? <Check /> : null}</span>{item.label}</div>)}
          </div>
          <Button type="submit" disabled={submitting} className="proposal-generate-button">{submitting ? "Generating PDF…" : submitLabel}{!submitting ? <ArrowRight /> : null}</Button>
          <p className="proposal-generation-note" role={submitting ? "status" : undefined}>{submitting ? "Preparing the document and its preview. This may take a few seconds." : bootstrap.me.is_admin ? "Creates a draft for review. You can approve your own proposal after checking it. The final PDF is available once approved." : "Creates a new version and notifies its reviewers. Another eligible reviewer must approve it before the final PDF is available."}</p>
          {onCancel ? <Button type="button" variant="ghost" onClick={onCancel} disabled={submitting} className="w-full">Cancel</Button> : null}
        </section>
        {loc ? <details className="proposal-workspace-facts"><summary>Workspace details</summary><p>{loc.config.address_lines.join(", ")}</p><dl><div><dt>Operations</dt><dd>{loc.config.operations.summary}</dd></div><div><dt>Parking included</dt><dd>{loc.config.parking.bikes_included} bikes · {loc.config.parking.cars_included} cars</dd></div>{loc.config.facilities.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>{!loc.has_map ? <p>No site map has been uploaded.</p> : null}</details> : null}
      </aside>
    </form>
  );
}
