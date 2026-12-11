import { statfs } from "node:fs/promises";
import type { Actor } from "./access";
import type { Kind } from "./validation";
import { hasModule, isSuperAdmin, permittedEntryKinds } from "./permissions";
import { dataDir } from "./config";
import { query } from "./db";
import { googleSignInEnabled } from "./identity";
import { mailSettings } from "./mail";

/** Request-scoped data only: never cache staff permissions across requests. */
export async function studioStatus(actor: Actor) {
  const kinds = permittedEntryKinds(actor);
  const [counts, [worker], disk, [enquiries]] = await Promise.all([
    kinds.length ? query<{ kind: Kind; total: number; published: number }>("SELECT kind,count(*)::int AS total,count(*) FILTER(WHERE published_revision IS NOT NULL)::int AS published FROM studio_entries WHERE deleted_at IS NULL AND kind=ANY($1::text[]) GROUP BY kind", [kinds]) : [],
    query<{ value: string }>("SELECT value FROM studio_meta WHERE key='worker-heartbeat'"),
    isSuperAdmin(actor) ? statfs(dataDir()).catch(() => null) : null,
    hasModule(actor, "enquiries") ? query<{ count: number }>("SELECT count(*)::int AS count FROM studio_enquiries WHERE status IN ('failed','pending')") : [],
  ]);
  const storage = disk ? { freeBytes: disk.bavail * disk.bsize, totalBytes: disk.blocks * disk.bsize, low: disk.bavail / Math.max(disk.blocks, 1) < 0.15 || disk.bavail * disk.bsize < 2 * 1024 ** 3 } : null;
  const mail = mailSettings();
  return { actor, storage, enquiriesNeedingFollowUp: enquiries?.count || 0, googleSignInEnabled: googleSignInEnabled(), counts, workerHealthy: Boolean(worker && Date.now() - new Date(worker.value).getTime() < 30000), localMail: mail.mode === "local", mailProblem: isSuperAdmin(actor) ? mail.problem : null };
}

export type StudioStatus = Awaited<ReturnType<typeof studioStatus>>;
