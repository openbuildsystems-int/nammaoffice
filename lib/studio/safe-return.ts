const proposalId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Only explicit Studio destinations are accepted; never navigate a supplied URL. */
export function safeAdminReturnTo(value: unknown): string {
  if (typeof value !== "string" || value.length > 512 || !value.startsWith("/") || value.startsWith("//") || /[\p{Cc}\\]/u.test(value)) return "/admin";
  const url = new URL(value, "https://studio-return.invalid");
  if (url.pathname === "/admin/opportunities") { const ids=url.searchParams.getAll("application"); return ids.length===1&&proposalId.test(ids[0])?`/admin/opportunities?application=${ids[0]}`:"/admin/opportunities"; }
  if (url.pathname === "/admin/opportunities/talent") return "/admin/opportunities/talent";
  if (url.pathname === "/admin") return "/admin";
  if (url.pathname === "/admin/ai-review") {
    const ids = url.searchParams.getAll("review");
    return ids.length === 1 && proposalId.test(ids[0]) ? `/admin/ai-review?review=${ids[0]}` : "/admin/ai-review";
  }
  if (url.pathname === "/admin/reimbursements") {
    const ids = url.searchParams.getAll("request");
    return ids.length === 1 && proposalId.test(ids[0]) ? `/admin/reimbursements?request=${ids[0]}` : "/admin/reimbursements";
  }
  if (url.pathname !== "/admin/proposals") return "/admin";
  const ids = url.searchParams.getAll("proposal");
  return ids.length === 1 && proposalId.test(ids[0]) ? `/admin/proposals?proposal=${ids[0]}` : "/admin/proposals";
}

export function proposalReturnTo(value: unknown): string {
  return typeof value === "string" && proposalId.test(value) ? `/admin/proposals?proposal=${value}` : "/admin/proposals";
}

export function adminAuthHref(page: "login" | "forgot-password" | "reset-password", returnTo?: unknown): string {
  const destination = safeAdminReturnTo(returnTo);
  return destination === "/admin" ? `/admin/${page}` : `/admin/${page}?${new URLSearchParams({ returnTo: destination })}`;
}
