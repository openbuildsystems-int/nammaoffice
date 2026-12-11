import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { query } from "./db";
import { trustedOrigins } from "./config";
import { allowedStaffEmail } from "./identity";
import type { Role } from "./validation";
import { roles, isAdmin, isSuperAdmin, hasModule, type Module } from "./permissions";
import type { PoolClient } from "pg";
import { adminAuthHref } from "./safe-return";
import { ZodError } from "zod";
import { validationFailure } from "./validation-errors";
export class StudioError extends Error { constructor(message: string, public status = 400, public fieldErrors?: Record<string, string[]>) { super(message); } }
export type Actor = { id: string; name: string; email: string; role: Role; modules?: Module[] };
export function requireModule(actor: Actor, module: Module) {
  if (!hasModule(actor, module)) throw new StudioError("You do not have access to this module. Contact an administrator.", 403);
}
/** Serialize content/media mutations against staff access changes. */
export async function lockActor(db: PoolClient, actor: Actor) {
  const { rows: [current] } = await db.query<Actor & { disabled: boolean }>('SELECT id,name,email,role,modules,disabled FROM "user" WHERE id=$1 FOR SHARE', [actor.id]);
  if (!current || current.disabled || !roles.includes(current.role) || !allowedStaffEmail(current.email)) throw new StudioError("Your session expired. Please sign in.", 401);
  return current;
}
export async function actorFromHeaders(h: Headers): Promise<Actor | null> {
  const session = await auth.api.getSession({ headers: h });
  if (!session) return null;
  const [user] = await query<Actor & { disabled: boolean }>('SELECT id,name,email,role,modules,disabled FROM "user" WHERE id=$1', [session.user.id]);
  return user && !user.disabled && allowedStaffEmail(user.email) && roles.includes(user.role) ? {id:user.id,name:user.name,email:user.email,role:user.role,modules:user.modules} : null;
}
export async function requireActor(request?: Request, options: { admin?: boolean; superAdmin?: boolean; module?: Module } = {}) {
  const actor = await actorFromHeaders(request?.headers ?? await headers());
  if (!actor) throw new StudioError("Your session expired. Please sign in.", 401);
  if (options.superAdmin && !isSuperAdmin(actor)) throw new StudioError("Super admin access is required.", 403);
  if (options.admin && !isAdmin(actor)) throw new StudioError("Administrator access is required.", 403);
  if (options.module && !hasModule(actor, options.module)) throw new StudioError("You do not have access to this module. Contact an administrator.", 403);
  return actor;
}
export async function requirePage(options: { admin?: boolean; superAdmin?: boolean; module?: Module; returnTo?: string } = {}) {
  const actor = await actorFromHeaders(await headers());
  if (!actor) redirect(adminAuthHref("login",options.returnTo));
  if (options.superAdmin && !isSuperAdmin(actor) || options.admin && !isAdmin(actor) || options.module && !hasModule(actor, options.module)) redirect("/admin");
  return actor;
}
export function originCheck(request: Request) {
  if (!trustedOrigins().includes(request.headers.get("origin")||"") || request.headers.get("sec-fetch-site") === "cross-site") throw new StudioError("This request must come from the admin website.",403);
}
export async function boundedBytes(request: Request, max: number) {
  if (Number(request.headers.get("content-length")) > max) throw new StudioError("This upload is too large.",413);
  const chunks: Uint8Array[] = []; let size = 0; const reader = request.body?.getReader();
  if (reader) for (;;) { const {done,value} = await reader.read(); if (done) break; size += value.byteLength; if (size > max) { await reader.cancel(); throw new StudioError("This upload is too large.",413); } chunks.push(value); }
  return Buffer.concat(chunks);
}
export async function jsonBody(request: Request) {
  try { return JSON.parse((await boundedBytes(request,256*1024)).toString("utf8")); }
  catch(error) { if(error instanceof StudioError) throw error; throw new StudioError("Send valid JSON."); }
}
export async function multipartBody(request: Request, max: number) {
  const bytes = await boundedBytes(request, max);
  const upload = new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") || "" }, body: bytes });
  try { return await upload.formData(); }
  catch (error) {
    if (error instanceof TypeError) throw new StudioError("This upload could not be read. Choose the image again and retry.", 400);
    throw error;
  }
}
export function response(data: unknown, status = 200) { return Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}}); }
export function failure(error: unknown) {
  if (error instanceof StudioError) return response({error:error.message,...(error.fieldErrors ? {fieldErrors:error.fieldErrors} : {})},error.status);
  if(error instanceof ZodError) return response(validationFailure(error.issues),422);
  if(error && typeof error === "object" && "code" in error && error.code === "23505") return response({error:"This name or URL is already in use. Choose another."},409);
  console.error("Studio request failed", error);
  return response({error:"The operation could not be completed. Reload before retrying."},500);
}
export async function throttle(key: string, max = 30, seconds = 60) {
  const [row] = await query<{count:number}>(`INSERT INTO studio_limits(key,count,reset_at) VALUES($1,1,now()+$2*interval '1 second') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN studio_limits.reset_at<now() THEN 1 ELSE studio_limits.count+1 END,reset_at=CASE WHEN studio_limits.reset_at<now() THEN EXCLUDED.reset_at ELSE studio_limits.reset_at END RETURNING count`,[key,seconds]);
  if(row.count>max) throw new StudioError("Too many requests. Please wait a minute and retry.",429);
}
