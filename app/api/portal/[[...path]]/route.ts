import {requirePortalUser} from '@/lib/portal/access';
import {portalAPI} from '@/lib/portal/api';
import {failure} from '@/lib/studio/access';
type Context={params:Promise<{path?:string[]}>};
async function handle(request:Request,context:Context){try{return await portalAPI(request,(await context.params).path??[],{type:'portal',user:await requirePortalUser(request)});}catch(error){return failure(error);}}
export const GET=handle;export const POST=handle;export const PUT=handle;export const DELETE=handle;
