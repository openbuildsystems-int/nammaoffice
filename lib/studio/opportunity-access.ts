import 'server-only';
import {cache} from 'react';
import {headers} from 'next/headers';
import {notFound} from 'next/navigation';
import {actorFromHeaders} from './access';
import {hasModule} from './permissions';

/** Legacy curated talent is staff-only, including direct URLs and metadata reads. */
export const requireTalentStaff = cache(async () => {
  const actor = await actorFromHeaders(await headers());
  if (!actor || !hasModule(actor, 'opportunities')) notFound();
  return actor;
});
