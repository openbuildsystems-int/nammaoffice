"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { ResourceAvailability } from "../data/navigation";

/** One small database check on navigation or return to a tab; no polling or Blob calls. */
export function useResourceAvailability(initial: ResourceAvailability) {
  const [available, setAvailable] = useState(initial);
  const pathname = usePathname();
  useEffect(() => {
    const controller = new AbortController();
    let pending = false, lastCheck = 0;
    async function refresh() {
      if (pending || document.visibilityState === "hidden" || Date.now() - lastCheck < 2000) return;
      pending = true; lastCheck = Date.now();
      try {
        const response = await fetch("/api/public/navigation", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
        if (!response.ok) return;
        const value = await response.json();
        if (["blog", "case-study", "news"].every(key => typeof value[key] === "boolean")) setAvailable(value);
      } catch { /* Keep the last known menu during a temporary network failure. */ }
      finally { pending = false; }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [pathname]);
  return available;
}
