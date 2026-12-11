/** Shared types + fetch helpers for the Proposal Generator agent surface. */
import type { Addon, LocationAddon, ProposalAddon } from "@/lib/proposal-addons";

/** Authenticated, module-protected studio endpoints. */
export const PROPOSALS_API = "/api/studio/proposals";

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, detail: unknown) {
    super(typeof detail === "string" ? detail : `HTTP ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

/** Human wording for the backend's short error codes. */
const ERROR_TEXT: Record<string, string> = {
  approver_required: "You are not an eligible reviewer for this proposal.",
  self_approval_forbidden: "Employees cannot approve or reject proposals they created or generated. Ask another eligible reviewer.",
  no_approvers: "Ask an administrator to assign an independent module head before sending this proposal.",
  version_superseded: "A newer version exists. Only the current version can be acted on.",
  already_decided: "This version has already been decided.",
  not_approved: "The PDF can be downloaded only after approval.",
  proposal_archived: "This proposal is archived.",
  version_conflict: "Someone else regenerated this proposal at the same moment. Reload and try again.",
  note_required: "Add a note explaining the rejection.",
  settings_missing: "Company settings are not set up yet. An admin needs to fill them in first.",
  settings_invalid: "Company settings are incomplete. An admin needs to fix them first.",
  location_invalid: "This location's details are incomplete. An admin needs to fix them first.",
  location_inactive: "This location is switched off.",
  renderer_unavailable: "The PDF renderer is not available right now. Try again in a minute.",
  render_failed: "The PDF could not be generated. Check the details and try again.",
  key_taken: "A location with this key already exists.",
  key_invalid: "Use lowercase letters, digits and dashes for the key.",
  image_too_large: "Image must be under 2 MB.",
  unsupported_image_type: "Use a PNG, JPEG or WebP image.",
  image_content_mismatch: "That file is not the image type it claims to be.",
  admin_required: "Only an administrator can do this.",
  agent_not_found: "You do not have access to this agent.",
  not_found: "This proposal does not exist or is not shared with you.",
  forbidden: "You can only change proposals you created.",
  org_required: "Your account is not attached to an organisation.",
  location_not_found: "That location no longer exists.",
  version_not_found: "That version does not exist.",
  file_not_found: "The PDF for that version is missing.",
  no_version: "Nothing has been generated yet.",
  empty_body: "No file was received.",
  settings_conflict: "Someone else saved these settings at the same moment. Reload and try again.",
  backend_unreachable: "The server is not reachable. Try again in a moment.",
};

function fallback(code: string): string {
  return `Something went wrong (${code}).`;
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const d = e.detail as { error?: string; errors?: { loc?: unknown[]; msg?: string }[] } | string | { msg?: string; loc?: unknown[] }[];
    if (typeof d === "string") return ERROR_TEXT[d] ?? fallback(d);
    if (Array.isArray(d)) {
      const first = d[0];
      const where = Array.isArray(first?.loc) ? first.loc.slice(1).join(".") : "";
      return `${where ? where + ": " : ""}${first?.msg ?? "Invalid input"}`;
    }
    if (d && typeof d === "object" && "error" in d && typeof d.error === "string") {
      return ERROR_TEXT[d.error] ?? d.error;
    }
    return e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong";
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${PROPOSALS_API}${path}`, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(60000),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("studio-session-expired"));
    const detail = data && typeof data === "object" && "detail" in data ? (data as { detail: unknown }).detail : data;
    throw new ApiError(r.status, detail);
  }
  return data as T;
}

export const fetcher = (url: string) =>
  fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) }).then(async (r) => {
    if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("studio-session-expired"));
      let detail: unknown = `HTTP ${r.status}`;
      try {
        const data = await r.json(); detail = data.detail ?? data;
      } catch {
        /* keep the status text */
      }
      throw new ApiError(r.status, detail);
    }
    return r.json();
  });

export async function uploadImage(path: string, file: File): Promise<void> {
  const r = await fetch(`${PROPOSALS_API}${path}`, {
    method: "PUT",
    headers: { "content-type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("studio-session-expired"));
    let detail: unknown = `HTTP ${r.status}`;
    try {
      const data = await r.json(); detail = data.detail ?? data;
    } catch {
      /* ignore */
    }
    throw new ApiError(r.status, detail);
  }
}

// ---------------------------------------------------------------- shapes

export type Operations = { label: string; summary: string; days: string; hours: string };
export type Parking = {
  bikes_included: number; bike_extra_rate: number; bike_extra_max: number;
  cars_included: number; car_extra_rate: number; car_extra_max: number;
};
export type Facility = { label: string; value: string };

export type LocationConfig = {
  default_seat_rate?: number | null;
  terms?: Terms | null;
  short_name: string;
  address_lines: string[];
  maps_url: string;
  map_caption: string;
  operations: Operations;
  configuration_type: string;
  workstation_size: string;
  amenities: string[];
  amenity_notes?: Record<string, string>;
  addons?: LocationAddon[];
  facilities: Facility[];
  parking: Parking;
  discussion_hall_allowance: string;
  operational_fit_extra: string[];
};

export type LocationOut = {
  id: string; key: string; name: string; config: LocationConfig;
  valid: boolean; has_map: boolean; is_active: boolean; updated_at: string | null; revision: number;
};

export type CompanyProfile = {
  legal_name: string; brand_name: string; tagline: string; gstin: string; phone: string;
  email: string; website: string; signatory_name: string; signatory_title: string;
  ref_prefix: string; validity_days: number;
};

export type Terms = {
  lock_in: string; agreement_period: string; security_deposit: string; gst: string;
  payment_terms: string; invoice_date: string; payment_due: string; escalation: string;
};

export type SettingsOut = {
  company: Partial<CompanyProfile>; terms: Terms; amenities: string[]; has_logo: boolean; configured: boolean;
  updated_at: string | null; revision: number;
};

export type SnapshotLocation = { id: string; key: string; name: string; config: LocationConfig };

export type Bootstrap = {
  agent_id: string;
  me: { user_id: string; email: string; is_admin: boolean; is_module_head?: boolean; can_review?: boolean };
  settings: SettingsOut;
  locations: LocationOut[];
  addons?: Addon[];
};

export type RequirementRow = { requirement: string; proposed: string; seat_equivalent: number };

export type ProposalInputs = {
  /** Set by the server from the location when generating a version. */
  standard_price_per_seat?: number | null;
  client_name: string; client_descriptor: string; seat_count: number; price_per_seat: number;
  configuration_type: string; workstation_size: string; operations: Operations | null;
  /** null = the location's defaults; a list = this deal's own selection. */
  amenities: string[] | null;
  amenity_notes?: Record<string, string>;
  addons?: ProposalAddon[];
  terms: Terms; requirements: RequirementRow[]; proposal_date: string; validity_days: number;
};

export type ProposalStatus = "pending_approval" | "approved" | "rejected" | "archived";

export type ProposalOut = {
  addons?: ProposalAddon[];
  gst?: string;
  id: string; ref_no: string; client_name: string; location_id: string | null;
  location_name: string | null; status: ProposalStatus; current_version: number;
  created_by: string; created_at: string | null; updated_at: string | null; archived_at: string | null;
  seat_count?: number; price_per_seat?: number; configuration_type?: string;
};

export type VersionOut = {
  id: string; version: number; status: "pending" | "approved" | "rejected" | "superseded";
  inputs: ProposalInputs; snapshot: { company: CompanyProfile; location: SnapshotLocation };
  pdf_sha256: string; page_count: number; generated_by: string; generated_at: string | null;
  decided_by: string | null; decided_at: string | null; decision_note: string | null;
};

export type EventOut = {
  id: number; action: string; actor_email: string | null; version_id: string | null;
  detail: Record<string, unknown>; at: string | null;
};

export type ProposalComment = {
  id: string; version_id: string; version: number; author_id: string; author_name: string; author_email: string;
  body: string; kind: "comment" | "approval" | "rejection"; created_at: string;
};
export type NotificationCounts = { queued: number; sent: number; failed: number; cancelled: number };

export type ProposalDetail = ProposalOut & {
  versions: VersionOut[];
  events: EventOut[];
  approvers: { id: string; name: string; email: string }[];
  notifications: NotificationCounts;
  comments: ProposalComment[];
  permissions: { can_regenerate: boolean; can_archive: boolean; can_decide: boolean; can_download: boolean; can_comment: boolean };
};

// ---------------------------------------------------------------- display

export const STATUS_META: Record<ProposalStatus, { label: string; className: string }> = {
  pending_approval: { label: "Pending approval", className: "bg-amber-100 text-amber-800 border-amber-200" },
  approved: { label: "Approved", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  rejected: { label: "Rejected", className: "bg-rose-100 text-rose-800 border-rose-200" },
  archived: { label: "Archived", className: "bg-slate-100 text-slate-700 border-slate-200" },
};

export const EVENT_LABEL: Record<string, string> = {
  generated: "Generated",
  cloned: "Cloned from another proposal",
  approved: "Approved",
  rejected: "Rejected",
  archived: "Archived",
  downloaded: "Downloaded",
  commented: "Comment added",
  comment_added: "Comment added",
};

const INR = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export function inr(n: number): string {
  return Number.isFinite(n) ? `₹${INR.format(n)}` : "—";
}

export function whenText(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const DEFAULT_TERMS: Terms = {
  lock_in: "3 Years",
  agreement_period: "5 Years",
  security_deposit: "06 Months",
  gst: "18% applicable on all charges",
  payment_terms: "Prepaid",
  invoice_date: "20th of every month",
  payment_due: "5th of every month",
  escalation: "5% per annum",
};

export const EMPTY_LOCATION: LocationConfig = {
  default_seat_rate: null,
  terms: null,
  short_name: "",
  address_lines: [],
  maps_url: "",
  map_caption: "Site location · Google Maps",
  operations: { label: "24 × 6", summary: "24 hours × 6 days", days: "Monday to Saturday", hours: "24 hrs" },
  configuration_type: "Managed office",
  workstation_size: "4 ft × 2 ft",
  amenities: [],
  facilities: [],
  parking: { bikes_included: 0, bike_extra_rate: 0, bike_extra_max: 0, cars_included: 0, car_extra_rate: 0, car_extra_max: 0 },
  discussion_hall_allowance: "up to 5 hrs/month/seat",
  operational_fit_extra: ["Single-window facility management"],
};

/** Field limits mirrored from backend/app/services/proposals/schemas.py. */
export const LIMITS = {
  company: {
    legal_name: 120, brand_name: 60, tagline: 160, gstin: 20, phone: 40, email: 120, website: 120,
    signatory_name: 80, signatory_title: 120, ref_prefix: 6,
  } as Record<keyof CompanyProfile, number>,
  terms: {
    lock_in: 60, agreement_period: 60, security_deposit: 60, gst: 100, payment_terms: 60,
    invoice_date: 60, payment_due: 60, escalation: 60,
  } as Record<keyof Terms, number>,
  seat_count: 100000,
  price_per_seat: 10000000,
  validity_days: 365,
  note: 2000,
  lists: { address_lines: 4, facilities: 6, operational_fit_extra: 3 },
};
export const REF_PREFIX_RE = /^[A-Z0-9]{1,6}$/;
