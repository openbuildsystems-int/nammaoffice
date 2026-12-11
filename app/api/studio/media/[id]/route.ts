import { z } from "zod";
import { requireActor,originCheck,jsonBody,response,failure } from "@/lib/studio/access";
import { uuid } from "@/lib/studio/validation";
import { mediaAction,getMedia } from "@/lib/studio/media";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,ctx:Context){try{const actor=await requireActor(request);const id=z.object({id:uuid}).parse(await ctx.params).id;return response(await getMedia(actor,id));}catch(error){return failure(error);}}
export async function PATCH(request:Request,ctx:Context){try{originCheck(request);const actor=await requireActor(request,{module:"media"}),id=z.object({id:uuid}).parse(await ctx.params).id;const data=z.object({action:z.enum(["trash","restore","retry"]),version:z.number().int().positive()}).strict().parse(await jsonBody(request));return response(await mediaAction(actor,id,data.version,data.action));}catch(error){return failure(error);}}
