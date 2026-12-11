/** Reserved, non-deliverable identities provisioned only by the demo seeder. */
export const portalDemoDomain='demo.nammaoffice.test';
export const isPortalDemoEmail=(email:string)=>email.trim().toLowerCase().split('@')[1]===portalDemoDomain;
/** Use the same eligibility message before onboarding and at final submission. */
export function applicationAccountIssue(isDemoJob:boolean,email:string){
 if(isDemoJob===isPortalDemoEmail(email))return null;
 return isDemoJob?'This is a demo job. Use a provided applicant demo account to test applying. Your personal account is still signed in.':'Demo accounts can apply only to demo jobs. Use your personal applicant account for this opportunity.';
}
export function isPortalDemoHost(origin:string){try{return ['staging.nammaoffice.com','127.0.0.1','localhost'].includes(new URL(origin).hostname);}catch{return false;}}
