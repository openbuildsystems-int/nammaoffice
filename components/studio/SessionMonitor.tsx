"use client";
import { useEffect } from "react";
import type { Actor } from "@/lib/studio/access";
/** Recheck active tabs after account changes; every API still authorizes independently. */
export function SessionMonitor({ actor }: { actor: Actor }) {
  useEffect(() => {
    const controller = new AbortController(); let pending = false, leaving = false;
    function expired() {
      if (leaving) return; leaving = true;
      // A full navigation also discards cached admin pages. Draft recovery stays per-account.
      window.location.replace("/admin/login");
    }
    async function check() {
      if (pending || leaving || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const result = await fetch("/api/studio/session", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
        if (result.status === 401) return expired();
        if (result.ok) { const current = await result.json(); if (current.id !== actor.id || current.role !== actor.role || JSON.stringify(current.modules) !== JSON.stringify(actor.modules)) expired(); }
      } catch { /* A temporary connection failure does not sign staff out. */ }
      finally { pending = false; }
    }
    // The server just authorized this page. Rechecking on mount adds another
    // round trip on every navigation; focus and periodic checks catch later changes.
    const timer = setInterval(check, 60000);
    window.addEventListener("focus", check); window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check); window.addEventListener("studio-session-expired", expired);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener("focus", check); window.removeEventListener("pageshow", check); document.removeEventListener("visibilitychange", check); window.removeEventListener("studio-session-expired", expired); };
  }, [actor.id, actor.role, actor.modules]);
  return null;
}
