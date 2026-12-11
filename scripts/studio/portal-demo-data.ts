import {createHash} from 'node:crypto';
import {profileSchema,jobSchema,companySchema,type ApplicationStatus} from '../../lib/portal/model';
export const demoSeedKey='portal-demo-20261207-v1';
export const demoId=(key:string)=>{const h=createHash('sha256').update(demoSeedKey+':'+key).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
const person=(key:string,name:string,purpose:string,realm:'portal'|'staff'='portal',role='')=>({key,name:name+' (Demo)',email:key+'@demo.nammaoffice.test',purpose,realm,role});
export const demoUsers=[
 person('admin','NammaOffice Portal Admin','Approve companies, oversee jobs and applications, inspect analytics','staff','admin'),
 person('editor','NammaOffice Posting Editor','Post on behalf of a company; cannot approve companies or suspend users','staff','member'),
 person('owner-tech','Arun Raman','Owner of Kaveri Tech Labs; post jobs and manage recruiters'),
 person('recruiter-tech','Meena Ravi','Recruiter at Kaveri Tech Labs; review applicants; no team administration'),
 person('owner-services','Divya Kumar','Owner of Kongu Business Services'),
 person('recruiter-services','Karthik Bala','Recruiter at Kongu Business Services; test company isolation'),
 person('owner-retail','Priya Nair','Owner of Meridian Retail & Logistics'),
 person('owner-pending','Vignesh Raj','Vaigai Creative Studio awaits company approval'),
 person('owner-rejected','Nila Suresh','Launchpad Hospitality needs corrections and resubmission'),
 person('owner-learning','Sanjay Das','Horizon Learning owner and job seeker in one account'),
 person('seeker-tech','Aadhav Kumar','Software candidate; start a fresh application to QA Automation Engineer'),
 person('seeker-design','Kavya Anand','Design candidate; includes interview, rejection and withdrawal examples'),
 person('seeker-accounts','Rithika Mani','Accounts candidate; saved resume and offer example'),
 person('seeker-marketing','Harini Siva','Marketing candidate; digital, sales and content roles'),
 person('seeker-operations','Surya Prakash','Operations candidate; hired and closed-job examples'),
 person('seeker-fresher','Ishaan Ravi','Graduate candidate; internship and entry-level roles'),
 person('new-seeker','New Job Seeker','Verified account with an empty profile for onboarding and resume upload'),
 person('invitee','New Hiring Teammate','No company membership; invite this address and accept through Demo inbox'),
];
export const demoCompanies=[
 {key:'tech',name:'Demo Kaveri Tech Labs',city:'Salem',owner:'owner-tech',recruiter:'recruiter-tech',status:'approved',description:'A fictional software product studio building web applications and data tools for growing businesses.'},
 {key:'services',name:'Demo Kongu Business Services',city:'Erode',owner:'owner-services',recruiter:'recruiter-services',status:'approved',description:'A fictional shared-services company supporting bookkeeping, customer operations and people administration.'},
 {key:'retail',name:'Demo Meridian Retail & Logistics',city:'Tirupur',owner:'owner-retail',status:'approved',description:'A fictional retail and distribution business connecting inventory operations, logistics and creative marketing.'},
 {key:'pending',name:'Demo Vaigai Creative Studio',city:'Trichy',owner:'owner-pending',status:'pending',description:'A fictional creative studio. This company is intentionally awaiting a portal administrator review.'},
 {key:'learning',name:'Demo Horizon Learning',city:'Hosur',owner:'owner-learning',status:'approved',staff:true,description:'A fictional learning-services company whose initial job descriptions are posted by NammaOffice staff on its behalf.'},
 {key:'rejected',name:'Demo Launchpad Hospitality',city:'Salem',owner:'owner-rejected',status:'rejected',description:'A fictional hospitality employer. Correct its details and resubmit to practise the company review process.'},
];
export function companyData(c:typeof demoCompanies[number]){return companySchema.parse({name:c.name,city:c.city,description:c.description+' Demonstration only; this is not a real employer or hiring campaign.',website:'https://example.com/'+c.key,contactEmail:c.owner+'@demo.nammaoffice.test',contactPhone:'+91 0000000000'});}
const profileSpecs=[
 ['seeker-tech','Frontend Developer','Salem',4,'React,TypeScript,Node.js,PostgreSQL,Playwright','Hybrid'],
 ['seeker-design','Product & Visual Designer','Trichy',3,'Figma,Prototyping,Design systems,Illustration,Accessibility','Remote'],
 ['seeker-accounts','Accounts Executive','Erode',5,'Bookkeeping,GST,Tally,Excel,Reconciliation','On-site'],
 ['seeker-marketing','Digital Marketing Specialist','Tirupur',3,'SEO,Content strategy,Analytics,Copywriting,CRM','Hybrid'],
 ['seeker-operations','Operations Coordinator','Salem',6,'Inventory,Logistics,Excel,Team coordination,Customer service','On-site'],
 ['seeker-fresher','Business & Research Graduate','Hosur',0,'Research,Excel,Communication,Presentations,Documentation','On-site'],
 ['owner-learning','Learning Programme Manager','Hosur',7,'Product strategy,Research,Training,Analytics,Recruiting','Hybrid'],
] as const;
export const demoProfiles=profileSpecs.map(([key,headline,city,experienceYears,skills,workMode],i)=>({key,data:profileSchema.parse({name:demoUsers.find(u=>u.key===key)!.name,headline,city,phone:'+91 000000000'+(i+1),experienceYears,skills:skills.split(','),workMode,summary:`Fictional ${headline.toLowerCase()} profile for testing NammaOffice Opportunities. All personal, employment and education details are sample data.`,experience:experienceYears?`${headline} | Fictional Sample Company\n${experienceYears} years of sample experience. Coordinated delivery, documented decisions and worked with cross-functional teams.\nSample project: improved a demonstration workflow and shared a measurable progress report.`:'Graduate project | Fictional Learning Institute\nCompleted a sample market research project, prepared a presentation and collaborated with a small project team.',education:'Sample degree | Fictional Learning Institute\nThis education history is fictional and supplied only for demonstration.',portfolio:'https://example.com/portfolio/'+key,linkedin:'',availability:'Available in 30 days (sample)'})}));
// Key, company, title, department, skills. Closed/expired/draft records follow the 24 open jobs.
const specs=[
 ['frontend','tech','Frontend Developer','Engineering','React,TypeScript,Accessibility'],['backend','tech','Backend Engineer','Engineering','Node.js,PostgreSQL,APIs'],['fullstack','tech','Full-stack Developer','Engineering','React,Node.js,SQL'],['qa','tech','QA Automation Engineer','Quality','Playwright,Testing,TypeScript'],['uiux','tech','UI/UX Designer','Design','Figma,Prototyping,Research'],['data','tech','Data Analyst','Analytics','SQL,Excel,Dashboards'],['devops','tech','DevOps Engineer','Engineering','Linux,Docker,CI/CD'],['product','tech','Product Manager','Product','Product strategy,Research,Communication'],
 ['accountant','services','Accountant','Accounts','Bookkeeping,Tally,Reconciliation'],['gst','services','GST Executive','Accounts','GST,Excel,Documentation'],['hr','services','HR Recruiter','People','Recruiting,Communication,Interviews'],['admin-office','services','Office Administrator','Administration','Excel,Coordination,Documentation'],['support','services','Customer Support Executive','Customer success','Customer service,Communication,CRM'],['sales','services','Sales Executive','Sales','CRM,Negotiation,Communication'],
 ['marketing','retail','Digital Marketing Executive','Marketing','SEO,Analytics,Content strategy'],['graphic','retail','Graphic Designer','Design','Figma,Illustration,Brand design'],['content','retail','Content Writer','Marketing','Copywriting,Research,Editing'],['operations','retail','Operations Executive','Operations','Inventory,Logistics,Excel'],['warehouse','retail','Warehouse Coordinator','Logistics','Inventory,Team coordination,Documentation'],['inventory','retail','Inventory Analyst','Analytics','Excel,SQL,Inventory'],
 ['bd','learning','Business Development Manager','Sales','Negotiation,CRM,Research'],['trainer','learning','Trainer','Learning','Training,Presentations,Communication'],['video','learning','Video Editor','Creative','Editing,Storytelling,Audio'],['intern','learning','Research Intern','Research','Research,Excel,Presentations'],
 ['pending-designer','pending','Brand Designer','Design','Figma,Brand design'],['pending-content','pending','Content Strategist','Marketing','Research,Content strategy'],['rejected-ops','rejected','Guest Relations Executive','Operations','Communication,Customer service'],['architect','tech','Solution Architect','Engineering','Architecture,Cloud'],['closed-support','tech','Support Lead','Support','Customer service,Team coordination'],['expired-network','tech','Network Engineer','Infrastructure','Networking,Linux'],
] as const;
export function demoJobs(){return specs.map(([key,company,title,department,skills],i)=>{const c=demoCompanies.find(c=>c.key===company)!;const closed=key==='closed-support',expired=key==='expired-network',draft=i>=24&&!closed&&!expired;const monthly=i>=8;const date=new Date(Date.now()+(expired?-3:120)*86400000).toISOString().slice(0,10);return {key,company,status:draft?'draft':closed?'closed':'published',expired,data:jobSchema.parse({title,department,city:c.city,workMode:(['On-site','Hybrid','Remote'] as const)[i%3],employmentType:key==='intern'?'Internship':i===21?'Part-time':i===22?'Contract':'Full-time',description:`DEMONSTRATION ONLY - This is a fictional job for testing NammaOffice Opportunities.\n\nAs a ${title} with ${c.name}, you would work with a small team, own clearly defined tasks and share progress with colleagues.\n\nSample responsibilities\n- Plan and deliver work for the ${department.toLowerCase()} team.\n- Maintain clear documentation and quality checks.\n- Collaborate with colleagues and communicate outcomes.\n\nUse a provided demo account to submit a sample application.`,requirements:`Working knowledge of ${skills.split(',').join(', ')}. Clear communication, attention to detail and an ability to collaborate. All requirements are fictional.`,benefits:'Sample benefits: structured onboarding, learning sessions and flexible leave. Demonstration only.',skills:skills.split(','),experienceMin:key==='intern'?0:i%4,experienceMax:key==='intern'?1:i%4+4,salaryMin:monthly?18000+i*1500:450000+i*75000,salaryMax:monthly?30000+i*2000:750000+i*100000,salaryPeriod:monthly?'month':'year',deadline:date})};});}
export const demoApplications:Record<string,[string,ApplicationStatus][]>= {
 'seeker-tech':[['frontend','submitted'],['backend','reviewing'],['fullstack','shortlisted'],['data','interview'],['devops','offered'],['product','hired']],
 'seeker-design':[['uiux','submitted'],['graphic','shortlisted'],['video','interview'],['content','rejected'],['frontend','withdrawn']],
 'seeker-accounts':[['accountant','reviewing'],['gst','shortlisted'],['admin-office','interview'],['inventory','offered'],['operations','rejected']],
 'seeker-marketing':[['marketing','submitted'],['sales','reviewing'],['bd','shortlisted'],['content','offered'],['support','withdrawn']],
 'seeker-operations':[['operations','interview'],['warehouse','hired'],['inventory','reviewing'],['admin-office','submitted'],['support','shortlisted'],['closed-support','rejected']],
 'seeker-fresher':[['intern','submitted'],['content','reviewing'],['support','interview'],['sales','rejected'],['trainer','offered']],
 'owner-learning':[['product','submitted'],['data','shortlisted'],['marketing','interview'],['hr','reviewing']],
};
export function demoStatusPath(status:ApplicationStatus):ApplicationStatus[]{const path:ApplicationStatus[]=['submitted','reviewing','shortlisted','interview','offered','hired'];return status==='rejected'||status==='withdrawn'?['submitted','reviewing',status]:path.slice(0,path.indexOf(status)+1);}
