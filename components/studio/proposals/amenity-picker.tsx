"use client";

import * as React from "react";
import { toast } from "sonner";
import { Check, ChevronsUpDown, Plus, X } from "lucide-react";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { normalizeAmenityName } from "@/lib/studio/custom-amenities";
import { cn } from "@/lib/utils";
import { api, errorText } from "./types";

/**
 * Searchable multi-select over the org's amenities catalogue. Selected items
 * show as chips; the dropdown lists the catalogue with the selected ones
 * ticked. Staff can add a new catalogue entry from inside the dropdown,
 * which is then selected straight away.
 */
export function AmenityPicker({
  id,
  catalogue,
  value,
  onChange,
  canAdd = false,
  onCatalogueChanged,
  placeholder = "Pick amenities",
}: {
  id?: string;
  catalogue: string[];
  value: string[];
  onChange: (next: string[]) => void;
  canAdd?: boolean;
  onCatalogueChanged?: (next: string[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const selected = new Set(value.map((v) => normalizeAmenityName(v)));
  // Anything selected that has since left the catalogue still shows, so an
  // old proposal's list is never silently trimmed.
  const options = [...new Map([...catalogue, ...value].map(label => [normalizeAmenityName(label), label])).values()];
  const needle = normalizeAmenityName(q);
  const shown = options.filter((o) => !needle || normalizeAmenityName(o).includes(needle));
  const exact = options.some((o) => normalizeAmenityName(o) === needle);

  function toggle(label: string) {
    if (selected.has(normalizeAmenityName(label))) {
      onChange(value.filter((v) => normalizeAmenityName(v) !== normalizeAmenityName(label)));
    } else {
      onChange([...value, label]);
    }
  }

  async function addNew() {
    const label = q.trim();
    if (!label || adding) return;
    setAdding(true);
    try {
      const res = await api<{ amenities: string[] }>("POST", "/settings/amenities", { label });
      onCatalogueChanged?.(res.amenities);
      const canonical = res.amenities.find((a) => normalizeAmenityName(a) === normalizeAmenityName(label)) ?? label;
      if (!selected.has(normalizeAmenityName(canonical))) {
        onChange([...value, canonical]);
      }
      setQ("");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            className="proposal-amenity-trigger flex w-full items-center justify-between rounded-md border border-input bg-transparent px-3 py-1.5 text-left text-base sm:text-sm"
          >
            <span className={cn(value.length === 0 && "text-muted-foreground")}>
              {value.length === 0 ? placeholder : `${value.length} selected`}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="proposal-amenity-popover w-[min(92vw,420px)] p-0">
          <div className="border-b border-border p-2">
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search amenities"
              placeholder="Search amenities"
              className="text-base sm:text-sm"
              maxLength={80}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canAdd && needle && !exact) { e.preventDefault(); void addNew(); }
              }}
            />
          </div>
          <ul role="listbox" aria-multiselectable className="max-h-64 overflow-y-auto p-1">
            {shown.map((o) => {
              const on = selected.has(normalizeAmenityName(o));
              return (
                <li key={o}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => toggle(o)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                      on && "text-primary",
                    )}
                  >
                    <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
                      {on ? <Check className="size-3" strokeWidth={3} /> : null}
                    </span>
                    <span className="min-w-0">{o}</span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && !(canAdd && needle) ? (
              <li className="px-2 py-3 text-center text-xs text-muted-foreground">Nothing matches.</li>
            ) : null}
            {canAdd && needle && !exact ? (
              <li>
                <button type="button" onClick={addNew} disabled={adding} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-primary hover:bg-muted">
                  <Plus className="size-4" /> Add “{q.trim()}” to the catalogue
                </button>
              </li>
            ) : null}
          </ul>
          <div className="flex items-center justify-between border-t border-border px-2 py-1.5 text-xs text-muted-foreground">
            <span>{value.length} selected{catalogue.length ? ` · ${catalogue.length} in catalogue` : ""}</span>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setOpen(false)}>Done</Button>
          </div>
        </PopoverContent>
      </Popover>
      {value.length ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <button key={v} type="button" aria-label={`Remove ${v}`} onClick={() => toggle(v)} className="proposal-amenity-chip">
              <span>{v}</span><X className="size-3.5" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
