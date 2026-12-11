import "./env";
import { pool, query } from "../../lib/studio/db";
import { importProposalDirectory } from "../../lib/studio/proposal-location-directory";
import type { Actor } from "../../lib/studio/access";

// This task is authorized for staging. Production import requires its own release review.
const origin = new URL(process.env.BETTER_AUTH_URL || "http://invalid");
if (!["127.0.0.1", "localhost", "staging.nammaoffice.com"].includes(origin.hostname)) throw new Error("Use an isolated local environment or the approved staging environment.");
const args = process.argv.slice(2);
if (args.some(arg => arg !== "--apply" && !arg.startsWith("--actor-email=") && !arg.startsWith("--expected="))) throw new Error("Unknown import option.");
const email = args.find(arg => arg.startsWith("--actor-email="))?.slice("--actor-email=".length);
const expectedDigest = args.find(arg => arg.startsWith("--expected="))?.slice("--expected=".length);
if (!email) throw new Error("Supply the active administrator's --actor-email for the audit log.");
if (args.includes("--apply") && !expectedDigest) throw new Error("Review the preview, then supply its --expected digest when applying.");
try {
  const [actor] = await query<Actor & { disabled: boolean; activatedAt: unknown }>('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" WHERE lower(email)=lower($1)', [email]);
  if (!actor || actor.disabled || !actor.activatedAt) throw new Error("The administrator account must be active.");
  console.log(JSON.stringify(await importProposalDirectory(actor, { apply: args.includes("--apply"), expectedDigest }), null, 2));
} finally { await pool.end(); }
