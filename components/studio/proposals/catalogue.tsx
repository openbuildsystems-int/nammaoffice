"use client";

import * as React from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { amenities as standardAmenities } from "@/lib/data/amenities";
import { normalizeAmenityName } from "@/lib/studio/custom-amenities";
import { AddonCatalogue } from "./addons";
import { SettingsTabs } from "./settings-tabs";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { api, errorText, type Bootstrap } from "./types";

function AmenitiesCatalogue({ bootstrap, onChanged }: { bootstrap: Bootstrap; onChanged: () => void }) {
  const [name, setName] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [local, setLocal] = React.useState<{ source: string[]; items: string[] } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const pending = React.useRef(false);
  const [error, setError] = React.useState("");
  const [remove, setRemove] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  // Keep the immediate response visible while the parent refreshes.
  const catalogue = local?.source === bootstrap.settings.amenities ? local.items : bootstrap.settings.amenities;
  const matches = catalogue.filter(label => normalizeAmenityName(label).includes(normalizeAmenityName(search)));
  const standard = new Set(standardAmenities.map(a => normalizeAmenityName(a.name)));
  const usedAt = (label: string) => bootstrap.locations.filter(l => l.config.amenities.some(a => normalizeAmenityName(a) === normalizeAmenityName(label))).length;
  async function save(label: string, deleting = false) {
    if (pending.current) return;
    if (!deleting && (label.trim().length < 2 || label.trim().length > 80)) { setError("Use 2–80 characters for the amenity name."); input.current?.focus(); return; }
    if (!deleting && catalogue.some(a => normalizeAmenityName(a) === normalizeAmenityName(label))) { setError("This amenity is already in the shared list. Select it in a location."); input.current?.focus(); return; }
    pending.current = true; setBusy(true); setError("");
    try {
      const result = await api<{ amenities: string[] }>(deleting ? "DELETE" : "POST", "/settings/amenities", { label });
      setLocal({ source: bootstrap.settings.amenities, items: result.amenities }); setRemove(null);
      if (!deleting) { setName(""); setSearch(""); }
      toast.success(deleting ? "Amenity removed from the shared list." : "Amenity saved. It is now available to every location.");
      onChanged();
    } catch (e) { setError(errorText(e)); }
    finally { pending.current = false; setBusy(false); }
  }
  return <section aria-label="Shared included amenities" className="catalogue-section">
    <div className="catalogue-section-heading"><div><h3>Included amenities</h3><p>Services included in the seat price. Add them here, then choose which ones each location provides.</p></div><span className="catalogue-kind">No extra charge</span></div>
    <form className="catalogue-add-amenity" onSubmit={event => { event.preventDefault(); void save(name.trim()); }}>
      <label htmlFor="shared-amenity-name">New amenity name</label>
      <div><Input ref={input} id="shared-amenity-name" value={name} onChange={event => { setName(event.target.value); setError(""); }} placeholder="e.g. Drinking water" maxLength={80} disabled={busy} /><Button type="submit" disabled={busy}><Plus />Add amenity</Button></div>
      <small>Saves immediately to the shared list.</small>
    </form>
    {error && <p className="proposal-inline-error" role="alert">{error}</p>}
    <div className="catalogue-toolbar"><Input type="search" aria-label="Search shared amenities" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search amenities" /><span>{matches.length} {search ? "matching" : "shared"} amenities</span></div>
    <ul className="catalogue-amenity-list">
      {matches.map(label => {
        const locations = usedAt(label);
        const removable = bootstrap.me.is_admin && !standard.has(normalizeAmenityName(label)) && !locations;
        return <li key={label}><div><strong>{label}</strong><small>{locations ? `Included at ${locations} ${locations === 1 ? "location" : "locations"}` : "Available to select in locations"}</small></div>
          {removable && <Button type="button" variant="ghost" size="icon" aria-label={`Remove shared amenity ${label}`} disabled={busy} onClick={() => setRemove(label)}><Trash2 /></Button>}
          {remove === label && <div className="catalogue-remove-confirm"><p>Remove “{label}” from the shared list? Saved proposals keep their amenities.</p><Button type="button" size="sm" disabled={busy} onClick={() => void save(label, true)}>Remove amenity</Button><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setRemove(null)}>Keep amenity</Button></div>}
        </li>;
      })}
      {!matches.length && <li className="catalogue-empty">No matching amenities. Try another search or add a new name above.</li>}
    </ul>
  </section>;
}

export function SharedCatalogue({ bootstrap, onChanged, onLocations }: { bootstrap: Bootstrap; onChanged: () => void; onLocations?: () => void }) {
  const [tab, setTab] = React.useState<"amenities" | "addons">("amenities");
  return <div className="shared-catalogue">
    <header className="catalogue-heading"><div><h2>Shared amenities & premium addons</h2><p>One common list for all locations. Included amenities come with the seat price; premium addons are charged separately.</p></div>{onLocations && <Button type="button" variant="outline" onClick={onLocations}>Manage locations<ArrowRight /></Button>}</header>
    <details className="catalogue-price-help"><summary>How default prices work <span>Shared price → Location → Proposal</span></summary>
    <ol className="catalogue-price-flow" aria-label="How services and prices are applied">
      <li><span>1</span><div><strong>Shared catalogue</strong><p>Add services and default addon prices here.</p></div></li>
      <li><span>2</span><div><strong>Location</strong><p>Choose availability and set a different price if needed.</p></div></li>
      <li><span>3</span><div><strong>Proposal</strong><p>Select extras and adjust the price for that customer.</p></div></li>
    </ol></details>
    <SettingsTabs id="catalogue" label="Shared catalogue" tabs={[{ id: "amenities", label: "Included amenities", count: bootstrap.settings.amenities.length }, { id: "addons", label: "Premium addons", count: bootstrap.addons?.length ?? 0 }]} value={tab} onChange={setTab} />
    <div role="tabpanel" id="catalogue-amenities-panel" aria-labelledby="catalogue-amenities-tab" hidden={tab !== "amenities"}><AmenitiesCatalogue bootstrap={bootstrap} onChanged={onChanged} /></div>
    <div role="tabpanel" id="catalogue-addons-panel" aria-labelledby="catalogue-addons-tab" hidden={tab !== "addons"}><AddonCatalogue catalogue={bootstrap.addons ?? []} locations={bootstrap.locations} canEdit={bootstrap.me.is_admin} onChanged={onChanged} /></div>
  </div>;
}
