import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { query } from "./db";
import type { PublicEntry } from "./public";
import { OPPORTUNITY_PAGE_SIZE, type OpportunityFilters } from "../opportunities";
import { requireTalentStaff } from "./opportunity-access";

/** Search only immutable published revisions, including when a newer draft exists. */
export const opportunityDirectory = cache(async (filters: OpportunityFilters) => {
  await requireTalentStaff();
  await connection();
  const literalSearch = filters.q.replace(/[\\%_]/g, value => `\\${value}`);
  const [result] = await query<{ total: number; page: number; items: PublicEntry[] }>(`
    WITH matching AS (
      SELECT e.id,e.kind,r.data,COALESCE(e.last_published_at,r.created_at) AS published_at,
        COALESCE(e.first_published_at,r.created_at) AS first_published_at,e.updated_at
      FROM studio_entries e JOIN studio_revisions r ON r.id=e.published_revision
      WHERE e.kind='opportunity' AND e.deleted_at IS NULL
        AND ($1='' OR concat_ws(' ',r.data->>'title',r.data->>'excerpt',r.data->>'category',r.data->'opportunity'->>'headline',r.data->'opportunity'->>'skills') ILIKE '%' || $1 || '%')
        AND ($2='' OR r.data->'opportunity'->>'city'=$2)
        AND ($3='' OR r.data->>'category'=$3)
        AND ($4='' OR r.data->'opportunity'->>'workMode'=$4)
    ), totals AS (SELECT count(*)::int AS total FROM matching), paging AS (
      SELECT total,LEAST($5::int,GREATEST(1,ceil(total::numeric/$6)::int)) AS page FROM totals
    )
    SELECT total,page,COALESCE((SELECT jsonb_agg(item ORDER BY item.first_published_at DESC,item.id) FROM (
      SELECT * FROM matching ORDER BY first_published_at DESC,id LIMIT $6 OFFSET ((SELECT page FROM paging)-1)*$6
    ) item),'[]'::jsonb) AS items FROM paging
  `, [literalSearch, filters.city, filters.category, filters.mode, filters.page, OPPORTUNITY_PAGE_SIZE]);
  return { ...result, pages: Math.max(1, Math.ceil(result.total / OPPORTUNITY_PAGE_SIZE)) };
});

export const opportunityOptions = cache(async () => {
  await requireTalentStaff();
  await connection();
  const rows = await query<{ city: string; category: string }>(`SELECT DISTINCT r.data->'opportunity'->>'city' AS city,r.data->>'category' AS category
    FROM studio_entries e JOIN studio_revisions r ON r.id=e.published_revision WHERE e.kind='opportunity' AND e.deleted_at IS NULL`);
  return {
    cities: [...new Set(rows.map(row => row.city).filter(Boolean))].sort(),
    categories: [...new Set(rows.map(row => row.category).filter(Boolean))].sort(),
  };
});
