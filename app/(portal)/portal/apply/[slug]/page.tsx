import {notFound} from 'next/navigation';
import {headers} from 'next/headers';
import {portalUser} from '@/lib/portal/access';
import {publicJob,getProfile,listApplications} from '@/lib/portal/store';
import {ApplyForm} from '@/components/portal/Apply';
import {ApplicationAuth} from '@/components/portal/ApplicationAuth';

export default async function Page({params}:{params:Promise<{slug:string}>}){
 const {slug}=await params,job=await publicJob(slug);
 if(!job)notFound();
 const user=await portalUser(await headers());
 if(!user&&!job.accepting)return <ApplyForm job={job} profile={null} email=""/>;
 if(!user)return <ApplicationAuth mode="login" returnTo={'/portal/apply/'+encodeURIComponent(slug)}/>;
 const [profile,applications]=await Promise.all([getProfile(user.id),listApplications({type:'portal',user},{jobId:job.id})]);
 return <ApplyForm job={job} email={user.email} profile={profile} existing={applications.items[0]?.id}/>;
}
