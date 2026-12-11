"use client";

import * as React from "react";
import { Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { BILLING_LABELS, addonPrice, addonLineBase, priceError, type Addon, type BillingPeriod, type LocationAddon, type ProposalAddon } from "@/lib/proposal-addons";
import { gstRate, inclusivePrice } from "@/lib/proposal-pricing";
import { api, errorText, inr, type LocationOut } from "./types";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { NumberInput } from "./form-validation";

/** Blank inherits; zero is a deliberate price. Invalid text must never become zero. */
function PriceInput({ value, onChange, label, placeholder }: { value: number | null; onChange: (n: number | null) => void; label: string; placeholder?: string }) {
  const [text, setText] = React.useState(value === null ? "" : String(value));
  const last = React.useRef(value);
  React.useEffect(() => {
    if (!Object.is(value, last.current)) { last.current = value; setText(value === null ? "" : Number.isFinite(value) ? String(value) : ""); }
  }, [value]);
  const issue = priceError(value);
  return <div><Input aria-label={label} aria-invalid={!!issue} inputMode="decimal" value={text} placeholder={placeholder} onChange={event => {
    const raw = event.target.value;
    const next = raw.trim() === "" ? null : /^\d+(?:\.\d{0,2})?$/.test(raw) ? Number(raw) : NaN;
    setText(raw); last.current = next; onChange(next);
  }} />{issue && <p className="mt-1 text-xs text-rose-700">{issue}</p>}</div>;
}

function AddonEditor({ existing, onSaved, onCancel, onBusyChange }: { existing?: Addon; onSaved: (addon: Addon) => void; onCancel: () => void; onBusyChange?: (busy: boolean) => void }) {
  const [v, setV] = React.useState({
    name: existing?.name ?? "", category: existing?.category ?? "", description: existing?.description ?? "",
    unit_label: existing?.unit_label ?? "unit", billing_period: existing?.billing_period ?? "monthly" as BillingPeriod,
    default_price: existing?.default_price ?? null as number | null, is_active: existing?.is_active ?? true,
  });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const savingRef = React.useRef(false);
  const nameInput = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { nameInput.current?.focus(); }, []);
  async function save() {
    if (savingRef.current) return;
    const issue = !v.name.trim() || v.name.trim().length < 2 ? "Enter an addon name with at least two characters." : !v.unit_label.trim() ? "Enter a billing unit, such as seat, hour or connection." : priceError(v.default_price);
    if (issue) { setError(issue); return; }
    savingRef.current = true; setSaving(true); onBusyChange?.(true); setError("");
    try {
      const result = await api<Addon>(existing ? "PATCH" : "POST", existing ? `/addons/${existing.id}` : "/addons", { ...v, ...(existing ? { revision: existing.revision } : {}) });
      toast.success(existing ? "Shared addon updated." : "Addon added to the shared catalogue.");
      onSaved(result);
    } catch (e) { setError(errorText(e)); } finally { savingRef.current = false; setSaving(false); onBusyChange?.(false); }
  }
  return <fieldset disabled={saving} className="addon-editor min-w-0 space-y-3 rounded-xl border border-border bg-muted/20 p-4" onKeyDown={event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault(); event.stopPropagation(); void save();
    }
  }}>
    <legend className="px-1 text-sm font-semibold">{existing ? "Edit premium addon" : "Add premium addon"}</legend>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="addon-field">Addon name<Input ref={nameInput} value={v.name} maxLength={100} onChange={e => setV({ ...v, name: e.target.value })} placeholder="e.g. Dedicated internet" /></label>
      <label className="addon-field">Category<Input value={v.category} maxLength={80} onChange={e => setV({ ...v, category: e.target.value })} placeholder="Internet, meeting rooms…" /></label>
      <label className="addon-field">Billing<select className="addon-select" value={v.billing_period} onChange={e => setV({ ...v, billing_period: e.target.value as BillingPeriod })}>{Object.entries(BILLING_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="addon-field">Unit<Input aria-label="Unit" value={v.unit_label} maxLength={40} onChange={e => setV({ ...v, unit_label: e.target.value })} placeholder="seat, hour, connection…" /><small>What one quantity represents, e.g. one hour or one connection.</small></label>
      <div className="addon-field"><span>Default price per unit (₹, before GST)</span><PriceInput label="Default addon unit price" value={v.default_price} onChange={default_price => setV({ ...v, default_price })} placeholder="Enter a shared price" /><span className="text-xs font-normal text-muted-foreground">Used wherever this addon is enabled. Blank means price still needed; 0 means complimentary.</span></div>
      <label className="addon-field">Service details / allowance<Textarea value={v.description} maxLength={1000} onChange={e => setV({ ...v, description: e.target.value })} /></label>
    </div>
    {existing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.is_active} onChange={e => setV({ ...v, is_active: e.target.checked })} />Available for new proposals</label>}
    <p className="text-xs text-muted-foreground">Saves to the shared catalogue. Each location can use this default or set its own price. Saved proposals keep their quoted prices.</p>
    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" onClick={() => void save()}>{saving ? "Saving…" : "Save addon"}</Button><Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button></div>
  </fieldset>;
}

export function AddonCatalogue({ catalogue, locations = [], canEdit = true, onChanged }: { catalogue: Addon[]; locations?: LocationOut[]; canEdit?: boolean; onChanged: () => void }) {
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [priceFilter, setPriceFilter] = React.useState("");
  const [editing, setEditing] = React.useState<Addon | "new" | null>(null);
  const categories = [...new Set(catalogue.map(a => a.category).filter(Boolean))].sort();
  const matches = catalogue.filter(a => `${a.name} ${a.category}`.toLowerCase().includes(search.toLowerCase().trim()) && (!category || a.category === category) && (!priceFilter || (priceFilter === "missing" ? a.default_price === null : a.default_price !== null)));
  return <section className="catalogue-section" aria-label="Premium addon catalogue">
    <div className="catalogue-section-heading"><div><h3>Premium addons & default prices</h3><p>Optional extras charged separately. These prices are shared by every location that enables the addon.</p></div><Button type="button" disabled={!!editing} onClick={() => setEditing("new")}><Plus className="size-4" />Add premium addon</Button></div>
    {!canEdit && <p className="catalogue-permissions">You can add new services. Ask an administrator to change an existing addon or default price.</p>}
    {editing && <AddonEditor key={editing === "new" ? "new" : editing.id} existing={editing === "new" ? undefined : editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
    <div className="catalogue-toolbar"><Input type="search" aria-label="Search shared addons" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search addons" /><select aria-label="Filter addons by category" value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}</select><select aria-label="Filter addons by price" value={priceFilter} onChange={e => setPriceFilter(e.target.value)}><option value="">All prices</option><option value="missing">Price needed</option><option value="priced">Price set</option></select></div>
    <p className="catalogue-list-caption">{matches.length} {search || category || priceFilter ? "matching" : "shared"} addons · Default prices are before GST. Each proposal applies its location&apos;s GST rate.</p>
    <div className="catalogue-table-scroll" tabIndex={0} role="region" aria-label="Shared addon prices">
      <table className="catalogue-table"><thead><tr><th>Addon</th><th>Charged</th><th>Default price / unit</th><th>Available at</th>{canEdit && <th><span className="sr-only">Actions</span></th>}</tr></thead><tbody>{matches.map(addon => {
        const sites = locations.filter(l => l.config.addons?.some(a => a.addon_id === addon.id)).length;
        return <tr key={addon.id}>
          <td data-label="Addon"><strong>{addon.name}</strong><small>{addon.category || "General"}{!addon.is_active && " · Inactive"}</small>{addon.description && <details className="catalogue-service-details"><summary>Service details</summary><p>{addon.description}</p></details>}</td>
          <td data-label="Charged">{BILLING_LABELS[addon.billing_period]}<small>per {addon.unit_label}</small></td>
          <td data-label="Default price">{addon.default_price === null ? <span className="catalogue-price-missing">Price needed</span> : <><strong>{inr(addon.default_price)}</strong><small>{addon.default_price === 0 ? "Complimentary" : "Before GST"}</small></>}</td>
          <td data-label="Available at">{sites ? `${sites} ${sites === 1 ? "location" : "locations"}` : "Not assigned"}</td>
          {canEdit && <td className="catalogue-row-action"><Button type="button" variant="outline" size="sm" disabled={!!editing} onClick={() => setEditing(addon)} aria-label={`Edit addon ${addon.name}`}>{addon.default_price === null ? "Set price" : "Edit"}</Button></td>}
        </tr>;
      })}</tbody></table>
      {!matches.length && <p className="catalogue-empty">{catalogue.length ? "No matching addons. Change the search or filters." : "Add your first premium service and its default price above."}</p>}
    </div>
  </section>;
}

function AddonSearch({ items, selected, onSelect, onRemove }: {
  items: Addon[];
  selected: { id: string; name: string }[];
  onSelect: (addon: Addon) => void;
  onRemove: (id: string) => void;
}) {
  const [search, setSearch] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  const trigger = React.useRef<HTMLElement>(null);
  const tags = React.useRef<HTMLUListElement>(null);
  const newest = selected.at(-1)?.id;
  React.useEffect(() => { tags.current?.scrollTo({ top: 0 }); }, [newest]);
  const selectedIds = new Set(selected.map(a => a.id));
  const matches = items.filter(a => a.is_active && !selectedIds.has(a.id) && `${a.name} ${a.category}`.toLowerCase().includes(search.toLowerCase().trim()));
  return <div className="addon-picker">
    {selected.length > 0 && <ul ref={tags} className="addon-selected-tags" aria-label="Selected premium addons">
      {[...selected].reverse().map(addon => <li key={addon.id} className="addon-selected-tag">
        <span>{addon.name}</span><button type="button" aria-label={`Remove selected addon ${addon.name}`} onClick={() => { onRemove(addon.id); trigger.current?.focus(); }}><X aria-hidden="true" /></button>
      </li>)}
    </ul>}
    <details className="addon-search"><summary ref={trigger}><span>Select addons</span><small role="status">{selected.length ? `${selected.length} selected` : "None selected"}</small></summary><div className="mt-2"><Input ref={input} aria-label="Search available addons" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} placeholder="Search addons or categories" />
      <div className="mt-2 max-h-64 overflow-y-auto">{matches.map(addon => <button key={addon.id} type="button" className="addon-search-result" onClick={() => { onSelect(addon); setSearch(""); input.current?.focus(); }}><span>{addon.name}<small>{addon.category} · {BILLING_LABELS[addon.billing_period]} / {addon.unit_label}</small></span><Plus className="size-4 shrink-0" /></button>)}{!matches.length && <p className="p-3 text-xs text-muted-foreground">No more matching addons available.</p>}</div>
    </div></details>
  </div>;
}

export function LocationAddons({ catalogue, value, onChange, onCatalogueChanged, onBusyChange }: { catalogue: Addon[]; value: LocationAddon[]; onChange: (v: LocationAddon[]) => void; onCatalogueChanged: () => void; onBusyChange: (busy: boolean) => void }) {
  const [creating, setCreating] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [created, setCreated] = React.useState<Addon[]>([]);
  const currentValue = React.useRef(value);
  React.useEffect(() => { currentValue.current = value; }, [value]);
  const all = [...catalogue, ...created.filter(a => !catalogue.some(b => b.id === a.id))];
  const matches = value.filter(row => {
    const addon = all.find(a => a.id === row.addon_id);
    return `${addon?.name ?? "Unavailable addon"} ${addon?.category ?? ""}`.toLowerCase().includes(search.toLowerCase().trim());
  });
  return <section className="location-addon-section space-y-3 sm:col-span-2" aria-label="Location premium addons">
    <h3 className="text-sm font-semibold">Premium addons at this location</h3>
    <p className="text-xs text-muted-foreground">Choose extras this site can offer. Shared prices apply automatically; enter a location override only when this site charges differently.</p>
    <AddonSearch items={all} selected={value.map(row => ({ id: row.addon_id, name: all.find(a => a.id === row.addon_id)?.name ?? "Unavailable addon" }))} onSelect={a => { setSearch(""); onChange([...value, { addon_id: a.id, price_override: null }]); }} onRemove={id => onChange(value.filter(a => a.addon_id !== id))} />
    <div className="catalogue-toolbar"><Input type="search" aria-label="Search this location's addons" placeholder="Search selected addons" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} /><span>{value.length} available here</span></div>
    <div className="catalogue-table-scroll location-addon-list" tabIndex={0} role="region" aria-label="Location addon prices">
    <table className="catalogue-table"><thead><tr><th>Selected addon</th><th>Shared default</th><th>Location override (optional)</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
    {matches.map(row => {
      const addon = all.find(a => a.id === row.addon_id);
      const patch = (price_override: number | null) => onChange(value.map(a => a.addon_id === row.addon_id ? { ...a, price_override } : a));
      return <tr key={row.addon_id}>
        <td data-label="Addon"><strong>{addon?.name ?? "Unavailable addon"}</strong><small>{addon ? `${BILLING_LABELS[addon.billing_period]} · per ${addon.unit_label}${!addon.is_active ? " · Inactive" : ""}` : "Remove this selection."}</small></td>
        <td data-label="Shared default">{addon?.default_price == null ? <span className="catalogue-price-missing">Price needed</span> : <><strong>{inr(addon.default_price)}</strong><small>Before GST</small></>}</td>
        <td data-label="Location override (₹, before GST)" className="location-addon-override"><PriceInput label={`Location price for ${addon?.name}`} value={row.price_override} placeholder={addon?.default_price == null ? "Enter a price" : `Default: ${inr(addon.default_price)}`} onChange={patch} />{row.price_override === null ? <small>{addon?.default_price == null ? "Set a price here or when quoting." : "Uses shared default"}</small> : <Button type="button" variant="ghost" size="sm" onClick={() => patch(null)}>Use common price</Button>}</td>
        <td className="catalogue-row-action"><Button type="button" variant="ghost" size="icon" aria-label={`Remove ${addon?.name ?? "unavailable addon"}`} onClick={() => onChange(value.filter(a => a.addon_id !== row.addon_id))}><Trash2 className="size-4" /></Button></td>
      </tr>;
    })}</tbody></table>
    {!matches.length && <p className="catalogue-empty">{value.length ? "No selected addons match your search." : "No extras selected yet. Use “Select addons” to choose from the shared list."}</p>}
    </div>
    <p className="text-xs text-muted-foreground">All unit prices above are before GST. Save this location to apply availability and price changes.</p>
    {creating ? <AddonEditor onBusyChange={onBusyChange} onCancel={() => setCreating(false)} onSaved={a => { setCreated(c => [...c, a]); onChange([...currentValue.current, { addon_id: a.id, price_override: null }]); setSearch(a.name); setCreating(false); onCatalogueChanged(); }} /> : <div className="catalogue-create-inline"><span>Missing a service?</span><Button type="button" variant="outline" size="sm" onClick={() => setCreating(true)}><Plus className="size-4" />Create shared addon</Button><small>Also adds it to the shared catalogue.</small></div>}
  </section>;
}

export function ProposalAddons({ catalogue, available, value, onChange, gst }: { catalogue: Addon[]; available: LocationAddon[]; value: ProposalAddon[]; onChange: (rows: ProposalAddon[]) => void; gst: string }) {
  const rate = gstRate(gst);
  const offered = catalogue.filter(a => available.some(b => b.addon_id === a.id));
  return <section className="proposal-form-section space-y-3" aria-label="Proposal premium addons" id="proposal-addons">
    <div><h2 className="font-semibold">Premium addons</h2><p className="mt-1 text-xs text-muted-foreground">Optional services at this location. Quantities are units per month for monthly services, or estimated units for usage-based services. Price overrides apply only to this proposal.</p></div>
    <AddonSearch items={offered} selected={value.map(row => ({ id: row.addon_id, name: catalogue.find(a => a.id === row.addon_id)?.name ?? row.quote?.name ?? "Unavailable addon" }))} onSelect={addon => onChange([...value, { addon_id: addon.id, quantity: 1, price_override: null }])} onRemove={id => onChange(value.filter(a => a.addon_id !== id))} />
    {!offered.some(a => a.is_active) && <p className="text-sm text-muted-foreground">No premium addons configured here yet. An administrator can enable them in this location&apos;s settings.</p>}
    {value.map((row, index) => {
      const addon = catalogue.find(a => a.id === row.addon_id);
      const site = available.find(a => a.addon_id === row.addon_id);
      const inherited = addon && site ? addonPrice(addon, site) : null;
      const effective = row.price_override ?? inherited;
      const valid = addon?.is_active && site;
      const total = effective !== null && rate !== null ? inclusivePrice(addonLineBase(effective, row.quantity), rate) : NaN;
      const patch = (change: Partial<ProposalAddon>) => onChange(value.map((a, i) => i === index ? { ...a, ...change } : a));
      return <div key={row.addon_id} className="addon-card">
        <div className="flex items-start justify-between gap-3"><div><h3>{addon?.name ?? row.quote?.name ?? "Unavailable addon"}</h3><p className="text-xs text-muted-foreground">{addon ? `${BILLING_LABELS[addon.billing_period]} / ${addon.unit_label}` : ""}</p></div><Button type="button" size="icon" variant="ghost" aria-label={`Remove ${addon?.name ?? "unavailable addon"}`} onClick={() => onChange(value.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button></div>
        {!valid && <p role="alert" className="mt-2 text-sm text-rose-700">This addon is no longer available here. Remove it before generating.</p>}
        {addon?.description && <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{addon.description}</p>}
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="addon-field">Quantity<NumberInput aria-label={`Quantity for ${addon?.name}`} value={row.quantity} onValueChange={quantity => patch({ quantity })} /></label>
          <div className="addon-field"><span>Customer price override (₹, before GST)</span><small>{inherited === null ? "No default price set. Enter a price below." : `Default for this location: ${inr(inherited)} per ${addon?.unit_label ?? "unit"}`}</small><PriceInput label={`Proposal price for ${addon?.name}`} value={row.price_override} placeholder={inherited === null ? "Price required" : `Default: ${inr(inherited)}`} onChange={price_override => patch({ price_override })} /><Button type="button" variant="ghost" size="sm" disabled={row.price_override === null} onClick={() => patch({ price_override: null })}>Use location price</Button></div>
          <div className="addon-field"><span>{addon?.billing_period === "usage" ? "Estimated amount" : "Amount"}</span><strong className="text-base">{inr(total)}</strong><span className="text-xs font-normal text-muted-foreground">Inclusive of {rate ?? "—"}% GST</span></div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{row.price_override !== null ? "Proposal override" : site?.price_override != null ? "Location price" : "Common catalogue price"}{effective === null ? " · Set a price before generating." : ` · ${inr(effective)} before GST per ${addon?.unit_label ?? "unit"}`}</p>
      </div>;
    })}
  </section>;
}

export function AmenityNotes({ amenities, value, onChange }: { amenities: string[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  if (!amenities.length) return null;
  return <details className="mt-3 sm:col-span-2"><summary className="cursor-pointer text-sm font-medium">Included service details & allowances</summary><p className="my-2 text-xs text-muted-foreground">Optional details printed below each included amenity, such as bandwidth or included meeting-room hours.</p><div className="grid gap-3 sm:grid-cols-2">{amenities.map(name => <label key={name} className="addon-field">{name}<Textarea aria-label={`Included details for ${name}`} value={value[name] ?? ""} maxLength={1000} onChange={e => onChange({ ...value, [name]: e.target.value })} /></label>)}</div></details>;
}
