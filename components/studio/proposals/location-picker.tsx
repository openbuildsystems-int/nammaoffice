"use client";

import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import type { LocationOut } from "./types";

export function LocationPicker({ id, locations, value, onChange, ...props }: {
  id?: string; locations: LocationOut[]; value: string; onChange: (id: string) => void;
  ref?: React.Ref<HTMLButtonElement>;
  "aria-invalid"?: boolean; "aria-describedby"?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [active, setActive] = React.useState(0);
  const listId = React.useId();
  const needle = search.trim().toLocaleLowerCase();
  const shown = locations.filter(l => `${l.name} ${l.config.short_name} ${l.config.address_lines.join(" ")}`.toLocaleLowerCase().includes(needle));
  const selected = locations.find(l => l.id === value);
  function choose(location: LocationOut) { onChange(location.id); setOpen(false); }
  return <Popover open={open} onOpenChange={next => { setOpen(next); setSearch(""); setActive(0); }}>
    <PopoverTrigger asChild><button {...props} id={id} type="button" aria-haspopup="listbox" aria-expanded={open} className="proposal-amenity-trigger flex w-full items-center justify-between rounded-md border border-input px-3 py-1.5 text-left text-sm">
      <span>{selected ? `${selected.name}${selected.is_active && selected.valid ? "" : " (inactive)"}` : "Choose a location"}</span><ChevronsUpDown className="size-4 shrink-0" />
    </button></PopoverTrigger>
    <PopoverContent align="start" className="proposal-amenity-popover w-[min(92vw,480px)] p-2">
      <Input role="combobox" aria-label="Search locations" aria-controls={listId} aria-expanded={open} aria-autocomplete="list" aria-activedescendant={shown[active] ? `${listId}-${shown[active].id}` : undefined} placeholder="Search name, city or address" value={search} onChange={event => { setSearch(event.target.value); setActive(0); }} onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); const next = Math.max(0, Math.min(shown.length - 1, active + (event.key === "ArrowDown" ? 1 : -1))); setActive(next);
          document.getElementById(`${listId}-${shown[next]?.id}`)?.scrollIntoView({ block: "nearest" });
        } else if (event.key === "Enter") { event.preventDefault(); if (shown[active]) choose(shown[active]); }
      }} />
      <ul id={listId} role="listbox" aria-label="Locations" className="mt-2 max-h-64 overflow-y-auto">
        {shown.map((l, index) => <li key={l.id} id={`${listId}-${l.id}`} role="option" aria-selected={l.id === value}>
          <button type="button" tabIndex={-1} onMouseMove={() => setActive(index)} onClick={() => choose(l)} className={`flex w-full items-center gap-2 rounded p-2 text-left text-sm ${active === index ? "bg-muted" : ""}`}><Check aria-hidden="true" className={`size-4 shrink-0 ${l.id === value ? "" : "invisible"}`} /><span>{l.name}{!l.is_active || !l.valid ? " (inactive)" : ""}<small className="block text-muted-foreground">{l.config.address_lines.join(", ")}</small></span></button>
        </li>)}
      </ul>
      {!shown.length && <p role="status" className="p-3 text-sm text-muted-foreground">No locations match your search.</p>}
    </PopoverContent>
  </Popover>;
}
