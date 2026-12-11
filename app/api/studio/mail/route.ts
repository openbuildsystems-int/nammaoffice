import { query } from "@/lib/studio/db";
import path from "node:path";
import { requireActor,originCheck,response,failure,StudioError,throttle } from "@/lib/studio/access";
import { dataDir } from "@/lib/studio/config";
import { MailError,sendMail } from "@/lib/studio/mail";
import { readLocalMail } from "@/lib/studio/local-mail";
// Local outbox viewer. Only the fields the viewer needs leave the server.
export async function GET(request:Request){try{const actor=await requireActor(request,{superAdmin:true});if((process.env.CMS_MAIL_MODE||"local")!=="local")throw new StudioError("Not found.",404);const permitted=actor.role==="super_admin"?null:new Set((await query<{email:string}>('SELECT email FROM "user" WHERE role=\'member\' OR id=$1',[actor.id])).map(u=>u.email.toLowerCase()));return response(await readLocalMail(path.join(dataDir(),"mail"),permitted));}catch(error){return failure(error);}}
// Test email to the signed-in administrator's own address.
export async function POST(request:Request){try{
  originCheck(request);const actor=await requireActor(request,{superAdmin:true});await throttle(`mail-test:${actor.id}`,3);
  try{const sent=await sendMail("test",{name:actor.name,email:actor.email});return response({ok:true,to:actor.email,localMail:sent.mode==="local"});}
  catch(error){if(error instanceof MailError)throw new StudioError(error.message,502);throw error;}
}catch(error){return failure(error);}}
