"use client";

import { useState } from "react";
import useSWR from "swr";
import { amenities } from "@/lib/data/amenities";
import { resolveLocationAmenities } from "@/lib/location-amenities";
import { normalizeAmenityName } from "@/lib/studio/custom-amenities";
import type { LocationDetails } from "@/lib/studio/location-data";

async function catalogueRequest(label?: string): Promise<{ amenities: string[] }> {
  const response = await fetch("/api/studio/amenities", label === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load the shared amenities.");
  return result;
}

export function LocationAmenities({ value, onChange }: { value: LocationDetails; onChange: (value: LocationDetails) => void }) {
  const { data, error, mutate } = useSWR("/api/studio/amenities", () => catalogueRequest());
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const selected = resolveLocationAmenities(value);
  const options = new Map<string, string>();
  for (const label of [...(data?.amenities ?? amenities.map(a => a.name)), ...selected.map(a => a.name)]) options.set(normalizeAmenityName(label), label);
  const selectedNames = new Set(selected.map(a => normalizeAmenityName(a.name)));
  const needle = normalizeAmenityName(search);
  function toggle(label: string) {
    const key = normalizeAmenityName(label), current = selected.find(a => normalizeAmenityName(a.name) === key);
    if (current) {
      onChange({ ...value, amenities: value.amenities.filter(id => id !== current.id), customAmenities: value.customAmenities.filter(a => normalizeAmenityName(a.name) !== key) });
    } else {
      const base = amenities.find(a => normalizeAmenityName(a.name) === key);
      onChange(base ? { ...value, amenities: [...value.amenities, base.id], amenityOverrides: value.amenityOverrides.filter(a => a.id !== base.id) } : { ...value, customAmenities: [...value.customAmenities, { name: label, description: "" }] });
    }
  }
  async function add() {
    if (busy || !search.trim()) return;
    setBusy(true); setIssue("");
    try {
      const result = await catalogueRequest(search.trim()); await mutate(result, false);
      const canonical = result.amenities.find(a => normalizeAmenityName(a) === needle) ?? search.trim();
      if (!selectedNames.has(needle)) toggle(canonical);
      setSearch("");
    } catch (error) { setIssue(error instanceof Error ? error.message : "Could not add the amenity."); }
    finally { setBusy(false); }
  }
  return <fieldset style={{ marginTop: 30 }} disabled={busy}>
    <legend style={{ fontWeight: 600, marginBottom: 12 }}>Amenities</legend>
    <p className="studio-muted">Choose from the shared list used by locations and proposals. New amenities are saved to the shared list immediately.</p>
    {(issue || error) && <p role="alert" className="studio-alert">{issue || error.message}<button type="button" className="studio-button small" onClick={() => void mutate()}>Retry</button></p>}
    <label className="studio-field" style={{ marginTop: 12 }}>Search or add an amenity<input maxLength={80} value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (needle && !options.has(needle)) void add(); } }} placeholder="e.g. High-speed internet or EV charging" /></label>
    <div className="studio-two" style={{ maxHeight: 260, overflowY: "auto", padding: 4 }}>
      {[...options].filter(([key]) => key.includes(needle)).map(([key, label]) => <label key={key} className="studio-row" style={{ padding: "6px 0" }}><input type="checkbox" checked={selectedNames.has(key)} onChange={() => toggle(label)} />{label}</label>)}
    </div>
    {needle && !options.has(needle) && <button type="button" className="studio-button" onClick={() => void add()}>Add “{search.trim()}” to shared amenities</button>}
    <p className="studio-note" style={{ marginTop: 10 }}>{selected.length} selected · {options.size} in the shared catalogue</p>
  </fieldset>;
}
