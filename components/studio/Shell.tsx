"use client";
import {NammaOfficeMark} from "@/components/brand/NammaOfficeMark";
import { roleLabels } from "@/lib/studio/permissions";
import { studioLandingPath, studioNavigation, type StudioNavigationGroup, type StudioNavigationItem, type StudioNavigationLink } from "@/lib/studio/navigation";
import { SessionMonitor } from "./SessionMonitor";
import { StudioLink as Link, DraftNavigationProvider, useDraftNavigation } from "./DraftNavigation";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { BriefcaseBusiness, Receipt, FileSearch, MapPin, Files, PanelsTopLeft, Settings2, ChevronDown, ExternalLink, LogOut, Menu, X, type LucideIcon } from "lucide-react";
import type { Actor } from "@/lib/studio/access";
import { authClient } from "@/lib/studio/client";

type GroupId = StudioNavigationGroup["id"];
const icons: Record<string, LucideIcon> = { opportunities: BriefcaseBusiness, proposals: BriefcaseBusiness, reimbursements: Receipt, 'ai-review': FileSearch, locations: MapPin, content: Files, website: PanelsTopLeft, settings: Settings2 };
const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

function Navigation({ items, path, expanded, onToggle, onNavigate }: { items: StudioNavigationItem[]; path: string; expanded: GroupId | null; onToggle: (id: GroupId) => void; onNavigate?: () => void }) {
  const instance = useId();
  function link(item: StudioNavigationLink, child = false) {
    const Icon = icons[item.id];
    return <Link key={item.id} href={item.href} aria-current={isActive(path, item.href) ? "page" : undefined} className={`studio-nav-link${child ? " studio-nav-child" : ""}${isActive(path, item.href) ? " active" : ""}`} onNavigate={onNavigate}>
      {!child && Icon && <Icon size={17} aria-hidden="true" />}<span>{item.label}</span>
    </Link>;
  }
  return <nav className="studio-nav" aria-label="Studio navigation">
    <div className="studio-nav-items">{items.map(item => {
      if (item.kind === "link") return link(item);
      const Icon = icons[item.id], open = expanded === item.id;
      const current = item.children.some(child => isActive(path, child.href));
      const id = `${instance}-${item.id}`;
      return <div className="studio-nav-group" key={item.id}>
        <button type="button" className="studio-nav-group-toggle" aria-expanded={open} aria-controls={id} data-active={current || undefined} onClick={() => onToggle(item.id)}>
          <Icon size={17} aria-hidden="true" /><span>{item.label}</span><ChevronDown className="studio-nav-chevron" size={15} aria-hidden="true" />
        </button>
        <div id={id} className="studio-nav-children" hidden={!open}>{item.children.map(child => link(child, true))}</div>
      </div>;
    })}</div>
    <div className="studio-nav-footer"><Link href="/" target="_blank" rel="noopener"><ExternalLink size={15} aria-hidden="true" /><span>View website</span></Link></div>
  </nav>;
}

export function Shell(props: { actor: Actor; children: React.ReactNode }) {
  return <DraftNavigationProvider><StudioShell {...props} /></DraftNavigationProvider>;
}
function StudioShell({ actor, children }: { actor: Actor; children: React.ReactNode }) {
  const guard = useDraftNavigation(), path = usePathname();
  const shell = useRef<HTMLDivElement>(null), desktopNav = useRef<HTMLElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null), menuPanel = useRef<HTMLDivElement>(null), closeMenu = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState(""), [signingOut, setSigningOut] = useState(false), [menuOpen, setMenuOpen] = useState(false);
  const items = studioNavigation(actor);
  const activeGroup = items.find((item): item is StudioNavigationGroup => item.kind === "group" && item.children.some(child => isActive(path, child.href)));
  const current = items.flatMap(item => item.kind === "group" ? item.children : [item]).find(item => isActive(path, item.href));
  const [disclosure, setDisclosure] = useState<{ path: string; group: GroupId | null }>({ path, group: activeGroup?.id ?? null });
  // A new route uses its active group; user disclosure choices belong to the current page.
  const expanded = disclosure.path === path ? disclosure.group : activeGroup?.id ?? null;
  if (disclosure.path !== path) {
    setDisclosure({ path, group: activeGroup?.id ?? null });
    if (menuOpen) setMenuOpen(false);
  }
  function toggleGroup(group: GroupId) { setDisclosure({ path, group: expanded === group ? null : group }); }
  function changeMenu(open: boolean) {
    setMenuOpen(open);
    if (open) setDisclosure({ path, group: activeGroup?.id ?? null });
  }
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 801px)");
    const closeOnDesktop = () => { if (desktop.matches) setMenuOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  useEffect(() => {
    desktopNav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [path]);
  async function logout() {
    if (signingOut) return;
    setSigningOut(true); setError("");
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message || "Sign out failed. Please try again.");
      // Clear the previous account's in-memory router and data caches.
      window.location.replace("/admin/login");
    } catch (error) { setError((error as Error).message); setSigningOut(false); }
  }
  const navigation = { items, path, expanded, onToggle: toggleGroup };
  return <div className="studio studio-shell" ref={shell}>
    <SessionMonitor actor={actor} />
    <a className="studio-skip-link" href="#studio-content">Skip to workspace content</a>
    <header className="studio-header">
      <Link href={studioLandingPath(actor)} className="studio-brand"><NammaOfficeMark/><small>Admin workspace</small></Link>
      <div className="studio-header-account">
        <div className="studio-user-summary"><span className="studio-user-name" title={actor.name}>{actor.name}</span><span className="studio-muted">{roleLabels[actor.role]}</span></div>
        <button className="studio-button small" disabled={signingOut} onClick={() => void guard.leave(logout)}><LogOut size={14} aria-hidden="true" />{signingOut ? "Signing out…" : "Sign out"}</button>
      </div>
    </header>
    {error && <div className="studio-alert" role="alert">{error}</div>}
    <Dialog.Root open={menuOpen} onOpenChange={changeMenu}>
      <div className="studio-mobile-nav-bar">
        <span className="studio-current-section">{current?.label ?? "Workspace"}</span>
        <Dialog.Trigger asChild><button ref={menuTrigger} className="studio-menu-trigger" aria-label="Open workspace menu"><Menu size={18} aria-hidden="true" />Menu</button></Dialog.Trigger>
      </div>
      <Dialog.Portal container={shell.current}>
        <Dialog.Overlay className="studio-menu-overlay" />
        <Dialog.Content ref={menuPanel} className="studio-menu-panel" aria-describedby={undefined} onOpenAutoFocus={event => {
          event.preventDefault();
          const currentLink = menuPanel.current?.querySelector<HTMLAnchorElement>('[aria-current="page"]');
          if (currentLink?.getClientRects().length) currentLink.focus(); else closeMenu.current?.focus();
        }} onCloseAutoFocus={event => {
          event.preventDefault();
          if (menuTrigger.current?.getClientRects().length) menuTrigger.current.focus();
          else {
            const currentLink = desktopNav.current?.querySelector<HTMLAnchorElement>('[aria-current="page"]');
            if (currentLink?.getClientRects().length) currentLink.focus();
            else shell.current?.querySelector<HTMLElement>(".studio-brand")?.focus();
          }
        }}>
          <div className="studio-menu-heading"><Dialog.Title>Workspace menu</Dialog.Title><Dialog.Close asChild><button ref={closeMenu} className="studio-menu-close" aria-label="Close workspace menu"><X size={19} aria-hidden="true" /></button></Dialog.Close></div>
          <p className="studio-menu-account">{actor.name}<span>{roleLabels[actor.role]}</span></p>
          <Navigation {...navigation} onNavigate={() => setMenuOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    <div className="studio-layout">
      <aside className="studio-sidebar" ref={desktopNav}><Navigation {...navigation} /></aside>
      <main className="studio-main" tabIndex={-1} id="studio-content">{children}</main>
    </div>
  </div>;
}
