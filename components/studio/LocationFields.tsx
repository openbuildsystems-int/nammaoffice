"use client";
/* eslint-disable @next/next/no-img-element -- Local CMS images are already prepared by the media worker. */
import { useState } from "react";
import type { EntryData } from "@/lib/studio/validation";
import { slugify, workspaceOptions, type LocationDetails } from "@/lib/studio/location-data";
import { resolveLocationAmenities } from "@/lib/location-amenities";
import { LocationAmenities } from "./LocationAmenities";
import { MediaPicker, AdjustArtwork } from "./MediaLibrary";

type Props = { canManageMedia?: boolean; data: EntryData; onChange: <K extends keyof EntryData>(key: K, value: EntryData[K]) => void; cities: { name: string; slug: string }[] };
export function LocationFields({ data, onChange, cities, canManageMedia = false }: Props) {
  const [picker, setPicker] = useState(false);
  const [crop, setCrop] = useState<string | null>(null);
  const l = data.location;
  function change<K extends keyof LocationDetails>(key: K, value: LocationDetails[K]) { onChange("location", { ...l, [key]: value }); }
  function field(key: "address" | "mapQuery" | "phone" | "email" | "operatingHours", label: string, area = false) {
    return <label className="studio-field">{label}{area ? <textarea value={l[key]} onChange={e => key === "address" ? onChange("location", { ...l, address: e.target.value, mapQuery: "", latitude: null, longitude: null }) : change(key, e.target.value)} /> : <input type={key === "email" ? "email" : key === "phone" ? "tel" : "text"} value={l[key]} onChange={e => change(key, e.target.value)} />}</label>;
  }
  const photos = [...data.gallery.map(id => ({ id, src: `/media/${id}/display`, uploaded: true })), ...l.existingImages.map(src => ({ id: src, src, uploaded: false }))];
  return <>
    <h2 style={{ marginBottom: 12 }}>Centre details</h2>
    <p className="studio-muted" style={{ marginBottom: 22 }}>Fill in the essentials, add photos, then publish. New cities appear on the website automatically. New centres receive enquiries by WhatsApp; online room bookings require their rooms to be set up in Zoho.</p>
    <label className="studio-field">Centre name<input value={data.title} maxLength={180} onChange={e => onChange("title", e.target.value)} placeholder="e.g. Avinashi Road" /></label>
    <label className="studio-field">City<input list="location-cities" value={l.cityName} maxLength={100} placeholder="Choose a city or type a new one" onChange={e => { const value = e.target.value; onChange("location", { ...l, cityName: value, citySlug: cities.find(c => c.name.toLowerCase() === value.trim().toLowerCase())?.slug || slugify(value) }); }} /><datalist id="location-cities">{cities.map(c => <option key={c.slug} value={c.name} />)}</datalist></label>
    {field("address", "Full address", true)}
    <div className="studio-two">{field("phone", "Contact phone")}{field("email", "Contact email")}</div>
    {field("operatingHours", "Opening hours (e.g. Mon–Sat: 8 AM – 9 PM)")}
    <label className="studio-field">About this centre<textarea maxLength={500} value={data.excerpt} onChange={e => onChange("excerpt", e.target.value)} /><small>A short description for the location page and its preview. {data.excerpt.length}/500</small></label>
    <h2 style={{ margin: "28px 0 10px" }}>Photos</h2>
    <p className="studio-muted" style={{ marginBottom: 16 }}>The first photo is the cover. Upload once and reuse photos from your library.</p>
    <div className="studio-grid">{photos.map((photo, i) => <div key={photo.id} className="studio-card" style={{ padding: 10 }}><img src={photo.src} alt={`${data.title || "Centre"} photo ${i + 1}`} style={{ width: "100%", aspectRatio: "4/3", objectFit: "cover", borderRadius: 8 }} /><div className="studio-row" style={{ flexWrap: "wrap", marginTop: 10 }}>
      {i === 0 && <span className="studio-badge">Cover</span>}
      {photo.uploaded && <>{canManageMedia && <button className="studio-button small" onClick={() => setCrop(photo.id)}>Crop</button>}{i > 0 && <button className="studio-button small" onClick={() => onChange("gallery", [photo.id, ...data.gallery.filter(id => id !== photo.id)])}>Make cover</button>}</>}
      <button className="studio-button small" onClick={() => photo.uploaded ? onChange("gallery", data.gallery.filter(id => id !== photo.id)) : change("existingImages", l.existingImages.filter(src => src !== photo.src))}>Remove photo {i + 1}</button>
    </div></div>)}</div>
    <button className="studio-button" style={{ marginTop: 16 }} disabled={data.gallery.length >= 30} onClick={() => setPicker(true)}>Add photos</button>
    <LocationAmenities value={l} onChange={next => onChange("location", next)} />
    <fieldset style={{ marginTop: 30 }}><legend style={{ fontWeight: 600, marginBottom: 16 }}>Workspaces available</legend><div className="studio-two">{workspaceOptions.map(option => <label key={option.value} className="studio-row"><input type="checkbox" checked={l.workspaceTypes.includes(option.value)} onChange={e => change("workspaceTypes", e.target.checked ? [...l.workspaceTypes, option.value] : l.workspaceTypes.filter(v => v !== option.value))} />{option.label}</label>)}</div></fieldset>
    <details style={{ marginTop: 30 }}><summary style={{ cursor: "pointer", fontWeight: 600 }}>Map & search settings (optional)</summary><div style={{ marginTop: 20 }}>
      {field("mapQuery", "Map pin search (leave blank to use the address)")}
      <div className="studio-two">{(["latitude", "longitude"] as const).map(key => <label key={key} className="studio-field">{key === "latitude" ? "Latitude" : "Longitude"}<input type="number" step="any" min={key === "latitude" ? -90 : -180} max={key === "latitude" ? 90 : 180} value={l[key] ?? ""} onChange={e => change(key, e.target.value === "" ? null : Number(e.target.value))} /></label>)}</div>
      <label className="studio-field">Page URL<input value={data.slug} onChange={e => onChange("slug", slugify(e.target.value))} /><small>/locations/{l.citySlug || "city"}/{data.slug || "centre"}. Previous published URLs redirect automatically.</small></label>
      <label className="studio-field">Search title<input value={data.seoTitle} maxLength={70} onChange={e => onChange("seoTitle", e.target.value)} /><small>Leave blank to use the centre name and city.</small></label>
      <label className="studio-field">Search description<textarea value={data.seoDescription} maxLength={170} onChange={e => onChange("seoDescription", e.target.value)} /><small>Leave blank to use the centre description.</small></label>
      <label className="studio-field">Display order<input type="number" min={0} max={100000} value={data.order} onChange={e => onChange("order", Number(e.target.value))} /><small>Lower numbers appear first.</small></label>
      <label className="studio-field">Nearby landmarks (one per line)<textarea value={l.nearbyLandmarks.join("\n")} onChange={e => change("nearbyLandmarks", e.target.value.split("\n"))} /></label>
    </div></details>
    {picker && <MediaPicker canManageMedia={canManageMedia} purpose="image" onClose={() => setPicker(false)} onSelect={m => { onChange("gallery", [...new Set([...data.gallery, m.id])]); setPicker(false); }} />}
    {crop && canManageMedia && <AdjustArtwork id={crop} onClose={() => setCrop(null)} onReady={m => { onChange("gallery", data.gallery.map(id => id === crop ? m.id : id)); setCrop(null); }} />}
  </>;
}
export function LocationPreview({ data }: { data: EntryData }) {
  const l = data.location;
  const image = data.gallery[0] ? `/media/${data.gallery[0]}/display` : l.existingImages[0];
  return <><p className="studio-muted">{l.cityName}</p><h1 style={{ margin: "12px 0" }}>{data.title}</h1>{image && <img src={image} alt={data.title} style={{ width: "100%", borderRadius: 12, marginBottom: 20 }} />}<p>{data.excerpt}</p><address style={{ fontStyle: "normal", marginTop: 20 }}>{l.address}<br />{l.phone} · {l.email}</address><p style={{ marginTop: 12 }}>{l.operatingHours}</p><p style={{ marginTop: 12 }}>{resolveLocationAmenities(l).map(a => a.name).join(" · ")}</p></>;
}
