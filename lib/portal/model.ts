import { z } from 'zod';

export const workModes = ['On-site', 'Hybrid', 'Remote'] as const;
export const employmentTypes = ['Full-time', 'Part-time', 'Contract', 'Internship'] as const;
export const applicationStatuses = ['submitted','reviewing','shortlisted','interview','offered','hired','rejected','withdrawn'] as const;
export type ApplicationStatus = typeof applicationStatuses[number];
export const statusLabels: Record<ApplicationStatus,string> = {submitted:'Submitted',reviewing:'Under review',shortlisted:'Shortlisted',interview:'Interview',offered:'Offer made',hired:'Hired',rejected:'Not selected',withdrawn:'Withdrawn'};
export const consentVersion = 'application-sharing-v2-poster';
const text = (max: number) => z.string().trim().max(max);
const url = text(400).refine(s=>{if(!s)return true;try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}},'Use a full http or https URL without a username or password.').default('');
const phone = text(30).refine(s=>!s||/^\+?[\d ()-]+$/.test(s)&&s.replace(/\D/g,'').length>=7&&s.replace(/\D/g,'').length<=15,'Enter a valid phone number with 7 to 15 digits.').default('');
export const profileSchema = z.object({
  name:text(100).min(2,'Enter your full name.'),phone,headline:text(160).default(''),city:text(100).default(''),
  summary:text(4000).default(''),skills:z.array(text(70).min(1)).max(40).default([]),
  experienceYears:z.number().min(0).max(70).default(0),experience:text(10000).default(''),education:text(6000).default(''),
  portfolio:url,linkedin:url,availability:text(200).default(''),workMode:z.enum(workModes).default('On-site'),
});
export type ProfileData=z.infer<typeof profileSchema>;
const companyWebsite = text(400).default('').transform(value => {
  if (!value || /^https?:\/\//i.test(value)) return value;
  return 'https://' + value;
}).pipe(url.removeDefault()).refine(value => {
  if (!value) return true;
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || value.includes('\\')) return false;
  try {
    const {hostname} = new URL(value);
    return hostname.includes('.') && hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
  } catch { return false; }
}, 'Enter a company website such as example.com.');

export const companySchema = z.object({
  name:text(160).min(2,'Enter the company name.'),website:companyWebsite,description:text(5000).min(20,'Describe the company in at least 20 characters.'),
  city:text(100).min(2,'Enter the company location.'),contactEmail:z.email().max(254).transform(s=>s.toLowerCase()),contactPhone:phone,
});
export type CompanyData=z.infer<typeof companySchema>;
export const jobSchema = z.object({
  openings:z.number().int().positive().default(1),
  title:text(160).min(3,'Enter a job title.'),department:text(100).default(''),city:text(100).min(2,'Enter the job location or Remote.'),
  workMode:z.enum(workModes),employmentType:z.enum(employmentTypes),
  description:text(15000).min(50,'Describe the role in at least 50 characters.'),requirements:text(10000).min(20,'Add the requirements.'),benefits:text(5000).default(''),
  skills:z.array(text(70).min(1)).min(1,'Add at least one skill.').max(40),
  experienceMin:z.number().min(0).max(70),experienceMax:z.number().min(0).max(70),
  salaryMin:z.number().int().min(0).max(1000000000).nullable(),salaryMax:z.number().int().min(0).max(1000000000).nullable(),salaryPeriod:z.enum(['year','month']).default('year'),
  deadline:z.string().refine(s=>!s||/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(new Date(s+'T00:00:00Z').getTime())&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s,'Enter a valid closing date.').default(''),
}).refine(d=>d.experienceMax>=d.experienceMin,{message:'Maximum experience must be at least the minimum.',path:['experienceMax']})
 .refine(d=>(d.salaryMin===null)===(d.salaryMax===null)&& (d.salaryMin===null||d.salaryMax!>=d.salaryMin),{message:'Enter both salary amounts, with maximum at least minimum, or leave both blank.',path:['salaryMax']});
export type JobData=z.infer<typeof jobSchema>;
// Drafts may be incomplete. Publishing always applies the full schema above.
export const jobDraftSchema=z.object({...jobSchema.shape,city:text(100),description:text(15000),requirements:text(10000),skills:z.array(text(70).min(1)).max(40)});
export type Company={is_demo:boolean;id:string;name:string;data:CompanyData;status:'pending'|'approved'|'rejected'|'suspended';review_note:string;revision:number;role?:'owner'|'recruiter';created_at:string};
export type Job={is_demo:boolean;id:string;company_id:string;company_name:string;company_status:Company['status'];slug:string;draft:JobData;published:JobData|null;status:'draft'|'published'|'closed';revision:number;published_revision:number|null;created_by:string|null;staff_created_by:string|null;poster_name:string;poster_email:string;published_at:string|null;closes_at:string|null;application_count?:number;can_review_applications?:boolean;can_delete?:boolean};
export type Profile={user_id:string;data:ProfileData;resume_id:string|null;resume_filename:string|null;revision:number};
export type Application={id:string;job_id:string;applicant_id:string;profile_snapshot:ProfileData&{email:string};job_snapshot:JobData&{companyName:string};resume_id:string;cover_note:string;status:ApplicationStatus;revision:number;submitted_at:string;company_id:string;job_slug:string;events?:{id:string;kind:string;detail:{status?:string;note?:string};created_at:string}[]};
const transitions:Record<ApplicationStatus,readonly ApplicationStatus[]>={submitted:['reviewing','shortlisted','interview','rejected'],reviewing:['shortlisted','interview','rejected'],shortlisted:['interview','offered','rejected'],interview:['shortlisted','offered','rejected'],offered:['hired','rejected'],hired:[],rejected:[],withdrawn:[]};
export const nextApplicationStatuses=(status:ApplicationStatus)=>transitions[status];
export const canWithdraw=(status:ApplicationStatus)=>!['hired','rejected','withdrawn'].includes(status);
export function profileMissing(profile:Profile|null){return !profile?['Your profile','Phone number','Resume']: [!profile.data.name&&'Full name',!profile.data.phone&&'Phone number',!profile.data.city&&'City',!profile.data.headline&&'Professional title',!profile.resume_id&&'Resume'].filter(Boolean) as string[];}
export function safePortalReturn(value:unknown,fallback='/portal'){
 if(typeof value!=='string'||value.length>2048||!value.startsWith('/')||value.startsWith('//')||/[\p{Cc}\\]/u.test(value))return fallback;
 try{const u=new URL(value,'https://portal.invalid');return u.origin==='https://portal.invalid'&&(/^\/portal(?:\/|$)/.test(u.pathname)||/^\/opportunities(?:\/|$)/.test(u.pathname))&&!/^\/portal\/(login|signup|forgot-password|reset-password)/.test(u.pathname)?u.pathname+u.search+u.hash:fallback;}catch{return fallback;}
}
/** Public accounts are applicants. Preserve their job or existing submission destination. */
export function portalEntryDestination(returnTo?:string){
 const target=safePortalReturn(returnTo,'');
 return target&&target!=='/portal'?target:'/portal/profile';
}
export const deadlineAt=(date:string)=>date?new Date(date+'T23:59:59+05:30'):null;
export const blankJob:JobData={openings:1,title:'',department:'',city:'',workMode:'On-site',employmentType:'Full-time',description:'',requirements:'',benefits:'',skills:[],experienceMin:0,experienceMax:5,salaryMin:null,salaryMax:null,salaryPeriod:'year',deadline:''};
