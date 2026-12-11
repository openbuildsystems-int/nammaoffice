"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";

type Guard = { register: (save: (() => Promise<void>) | null) => void; leave: (navigate: () => void | Promise<void>) => Promise<void> };
const Context = createContext<Guard>({ register: () => {}, leave: async navigate => { await navigate(); } });
export const useDraftNavigation = () => useContext(Context);
export function DraftNavigationProvider({ children }: { children: ReactNode }) {
  const save = useRef<(() => Promise<void>) | null>(null);
  const pending = useRef(false);
  const [message, setMessage] = useState("");
  const register = useCallback((handler: (() => Promise<void>) | null) => { save.current = handler; }, []);
  const leave = useCallback(async (navigate: () => void | Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    try { await save.current?.(); setMessage(""); await navigate(); }
    catch { setMessage("Your changes could not be saved. You are still on this page. Check the error below and retry before leaving."); }
    finally { pending.current = false; }
  }, []);
  return <Context.Provider value={{ register, leave }}>{message && <div className="studio-alert" role="alert">{message}</div>}{children}</Context.Provider>;
}
export function StudioLink({ onNavigate, ...props }: ComponentProps<typeof Link>) {
  const guard = useDraftNavigation(); const router = useRouter();
  const [navigating, startTransition] = useTransition();
  return <>{navigating && <div className="studio-navigation-progress" role="status"><span>Opening page…</span></div>}<Link {...props} onNavigate={event => {
    let cancelled = false;
    onNavigate?.({ preventDefault: () => { cancelled = true; } }); if (cancelled) return;
    event.preventDefault();
    const href = typeof props.href === "string" ? props.href : props.href.pathname || "/admin";
    void guard.leave(() => startTransition(() => { if (props.replace) router.replace(href, { scroll: props.scroll }); else router.push(href, { scroll: props.scroll }); }));
  }} /></>;
}
