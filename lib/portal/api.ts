import {z} from 'zod';
import {failure,jsonBody,multipartBody,originCheck,response,StudioError,throttle} from '../studio/access';
import {resumeLimit,resumeResponse} from '../studio/opportunity-files';
import type {PortalActor} from './access';
import * as store from './store';
import {demoInbox} from './mail';
export async function portalAPI(request:Request,path:string[],actor:PortalActor){
 try{
  const method=request.method,params=new URL(request.url).searchParams,[resource,id,action,target]=path;
  if(method!=='GET'){originCheck(request);await throttle('portal-write:'+actor.type+':'+actor.user.id,80,60);}
  const data=()=>jsonBody(request), uuid=()=>store.idSchema.parse(id);
  const options=()=>({page:z.coerce.number().int().min(1).max(100000).parse(params.get('page')||1),q:(params.get('q')||'').slice(0,100),status:(params.get('status')||'').slice(0,30),companyId:params.has('companyId')?store.idSchema.parse(params.get('companyId')):undefined,jobId:params.has('jobId')?store.idSchema.parse(params.get('jobId')):undefined});
  if(resource==='demo-mail'&&method==='GET')return response(await demoInbox(actor));
  if(resource==='bootstrap'&&method==='GET')return response(await store.bootstrap(actor));
  if(resource==='companies'){
   if(!id&&method==='GET')return response(await store.listCompanies(actor,options()));
   if(!id&&method==='POST')return response(await store.saveCompany(actor,await data()),201);
   if(id&&!action&&method==='PUT')return response(await store.saveCompany(actor,{...await data(),id:uuid()}));
   if(action==='review'&&method==='POST')return response(await store.reviewCompany(actor,uuid(),await data()));
   if(action==='team'&&method==='GET')return response(await store.companyTeam(actor,uuid()));
   if(action==='invite'&&method==='POST'){await throttle('portal-invites:'+actor.user.id,10,3600);return response(await store.inviteMember(actor,uuid(),await data()));}
   if(action==='members'&&target&&method==='DELETE')return response(await store.removeMember(actor,uuid(),z.string().max(128).parse(target)));
   if(action==='invitations'&&target&&method==='DELETE')return response(await store.revokeInvitation(actor,uuid(),store.idSchema.parse(target)));
  }
  if(resource==='jobs'){
   if(!id&&method==='GET')return response(await store.listJobs(actor,options()));
   if(!id&&method==='POST')return response(await store.saveJob(actor,await data()),201);
   if(id&&!action&&method==='GET')return response(await store.getJob(actor,uuid()));
   if(id&&!action&&method==='PUT')return response(await store.saveJob(actor,{...await data(),id:uuid()}));
   if(id&&!action&&method==='DELETE')return response(await store.deleteJob(actor,uuid(),z.object({revision:z.number().int().positive()}).parse(await data()).revision));
   if(action==='close'&&method==='POST')return response(await store.closeJob(actor,uuid(),z.object({revision:z.number().int().positive()}).parse(await data()).revision));
   if(action==='apply'&&method==='POST'&&actor.type==='portal'){await throttle('portal-apply:'+actor.user.id,30,3600);return response(await store.apply(actor.user,uuid(),await data()),201);}
  }
  if(resource==='applications'){
   if(!id&&method==='GET')return response(await store.listApplications(actor,options()));
   if(id&&!action&&method==='GET')return response(await store.getApplication(actor,uuid()));
   if(action==='status'&&method==='POST')return response(await store.updateApplication(actor,uuid(),await data()));
   if(action==='resume'&&method==='GET')return resumeResponse(await store.applicationResume(actor,uuid()));
  }
  if(resource==='metrics'&&method==='GET')return response(await store.portalMetrics(actor,z.coerce.number().refine(n=>[7,30,90,365].includes(n)).parse(params.get('days')||30)));
  if(resource==='users'&&!id&&method==='GET')return response(await store.listPortalUsers(actor,options()));
  if(resource==='users'&&id&&action==='status'&&method==='POST')return response(await store.setPortalUserDisabled(actor,id,await data()));
  if(actor.type==='portal'){
   if(resource==='profile'&&method==='GET')return response(await store.getProfile(actor.user.id));
   if(resource==='profile'&&method==='PUT')return response(await store.saveProfile(actor.user,await data()));
   if(resource==='resumes'&&!id&&method==='POST'){await throttle('portal-resume:'+actor.user.id,20,3600);return response(await store.uploadPrivateResume(actor.user,(await multipartBody(request,resumeLimit+64*1024)).get('file')),201);}
   if(resource==='resumes'&&id&&method==='GET')return resumeResponse(await store.ownedResume(actor.user,uuid()));
   if(resource==='invitations'&&method==='GET')return response(await store.invitation(actor.user,params.get('token')||''));
   if(resource==='invitations'&&method==='POST')return response(await store.invitation(actor.user,z.object({token:z.string().max(100)}).parse(await data()).token,true));
  }
  throw new StudioError('This page or action was not found.',404);
 }catch(error){return failure(error);}
}
