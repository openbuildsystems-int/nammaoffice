/** Kept separate from Next's server wrapper so selection is exercised against PostgreSQL. */
export const promotionSelectionSQL = `
  SELECT e.id,r.data,m.variants->'display' AS artwork,mobile.variants->'display' AS "mobileArtwork" FROM studio_entries e
  JOIN studio_revisions r ON r.id=e.published_revision
  JOIN studio_media m ON m.id=NULLIF(r.data->>'coverMediaId','')::uuid AND m.status='ready'
  LEFT JOIN studio_media mobile ON mobile.id=NULLIF(r.data->>'mobileMediaId','')::uuid AND mobile.status='ready'
  WHERE e.kind='promotion' AND e.deleted_at IS NULL
    AND (NULLIF(r.data->>'startsAt','') IS NULL OR NULLIF(r.data->>'startsAt','')::timestamptz<=now())
    AND (NULLIF(r.data->>'endsAt','') IS NULL OR NULLIF(r.data->>'endsAt','')::timestamptz>now())
  ORDER BY CASE WHEN r.data->>'promotionMode'='poster' THEN 1 ELSE 0 END DESC,
    CASE WHEN r.data->>'promotionMode'='poster' THEN 0 ELSE COALESCE((r.data->>'priority')::int,0) END DESC,
    CASE WHEN r.data->>'promotionMode'='poster' THEN COALESCE(e.last_published_at,r.created_at) ELSE r.created_at END DESC,e.id
  LIMIT 1`;
