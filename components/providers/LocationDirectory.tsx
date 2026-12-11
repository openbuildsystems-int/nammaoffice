"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { LocationDirectory } from "@/lib/studio/location-directory";
const Context = createContext<LocationDirectory | null>(null);
export function LocationDirectoryProvider({ value, children }: { value: LocationDirectory; children: React.ReactNode }) {
  const [directory, setDirectory] = useState(value);
  const pathname = usePathname();
  useEffect(() => {
    const controller = new AbortController();
    let pending = false, queued = false, last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      if (controller.signal.aborted || document.visibilityState === "hidden") return;
      if (pending) { queued = true; return; }
      clearTimeout(timer);
      const delay = 2000 - (Date.now() - last);
      // Coalesce focus/visibility events without losing a refresh during a quick tab switch.
      if (delay > 0) { timer = setTimeout(refresh, delay); return; }
      pending = true; last = Date.now();
      try {
        const response = await fetch("/api/public/locations", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
        if (response.ok) {
          const next = await response.json();
          if (Array.isArray(next.cities) && Array.isArray(next.locations)) setDirectory(next);
        }
      } catch { /* Retain the published directory during temporary network interruptions. */ }
      finally { pending = false; if (queued) { queued = false; void refresh(); } }
    }
    void refresh();
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [pathname]);
  return <Context.Provider value={directory}>{children}</Context.Provider>;
}
export function useLocationDirectory() {
  const value = useContext(Context);
  if (!value) throw new Error("Location directory provider is required.");
  return value;
}
