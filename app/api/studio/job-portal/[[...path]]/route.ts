import {requireActor,failure} from '@/lib/studio/access';
import {portalAPI} from '@/lib/portal/api';
type Context={params:Promise<{path?:string[]}>};
async function handle(request:Request,context:Context){try{return await portalAPI(request,(await context.params).path??[],{type:'staff',user:await requireActor(request,{module:'opportunities'})});}catch(error){return failure(error);}}
export const GET=handle;export const POST=handle;export const PUT=handle;export const DELETE=handle;
