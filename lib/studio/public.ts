import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { query } from "./db";
import type { ResourceAvailability } from "../data/navigation";
import type { EntryData,Kind } from "./validation";
import { requireTalentStaff } from "./opportunity-access";
export type PublicEntry={id:string;kind:Kind;data:EntryData;updated_at:string;published_at:string;first_published_at?:string};
export const publicEntries=cache(async(kind:Kind,limit=200,offset=0):Promise<PublicEntry[]>=>{
  if(kind==='opportunity')await requireTalentStaff();
  // Render against committed database revisions. Scheduled publishing and edits
  // remain correct across worker processes, restarts and multiple web instances.
  await connection();
  return query<PublicEntry>(`SELECT e.id,e.kind,r.data,e.updated_at,COALESCE(e.last_published_at,r.created_at) AS published_at,COALESCE(e.first_published_at,r.created_at) AS first_published_at FROM studio_entries e JOIN studio_revisions r ON r.id=e.published_revision WHERE e.kind=$1 AND e.deleted_at IS NULL ORDER BY CASE WHEN e.kind IN ('logo','testimonial','location') THEN COALESCE((r.data->>'order')::integer,0) END ASC,COALESCE(NULLIF(r.data->>'date',''),to_char(r.created_at,'YYYY-MM-DD')) DESC,e.id LIMIT $2 OFFSET $3`,[kind,limit,offset]);
});
export const publicEntry=cache(async(kind:Kind,slug:string)=>{
  if(kind==='opportunity')await requireTalentStaff();
  await connection();const [row]=await query<PublicEntry>(`SELECT e.id,e.kind,r.data,e.updated_at,COALESCE(e.last_published_at,r.created_at) AS published_at,COALESCE(e.first_published_at,r.created_at) AS first_published_at FROM studio_slugs s JOIN studio_entries e ON e.id=s.entry_id JOIN studio_revisions r ON r.id=e.published_revision WHERE s.kind=$1 AND s.slug=$2 AND e.deleted_at IS NULL`,[kind,slug]);return row;
});
export const mediaURL=(id:string,variant="display")=>id?`/media/${id}/${variant}`:"";

/** Check public revisions, including live entries that also have private edits. */
export const publicResourceAvailability = cache(async (): Promise<ResourceAvailability> => {
  await connection();
  const rows = await query<{ kind: keyof ResourceAvailability; available: boolean }>(`
    SELECT kinds.kind, EXISTS (
      SELECT 1 FROM studio_entries e
      JOIN studio_revisions r ON r.id = e.published_revision
      WHERE e.kind = kinds.kind AND e.deleted_at IS NULL
    ) AS available
    FROM unnest($1::text[]) AS kinds(kind)
  `, [["blog", "case-study", "news"]]);
  const available: ResourceAvailability = { blog: false, "case-study": false, news: false };
  for (const row of rows) available[row.kind] = row.available;
  return available;
});
