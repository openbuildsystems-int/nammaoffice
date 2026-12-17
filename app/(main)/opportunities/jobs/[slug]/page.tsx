import Link from 'next/link';
import {notFound} from 'next/navigation';
import {publicJob} from '@/lib/portal/store';
import {pageMetadata} from '@/lib/seo';
import {OpportunityNav} from '@/components/portal/OpportunityNav';
import '@/components/portal/portal.css';

export const dynamic='force-dynamic';
type Props={params:Promise<{slug:string}>};
export async function generateMetadata({params}:Props){
  const job=await publicJob((await params).slug);
  if(!job)return {};
  return pageMetadata({title:job.published.title+' at '+job.company_name,description:job.published.description.slice(0,160),path:'/opportunities/jobs/'+job.slug,...(!job.accepting||job.is_demo?{robots:{index:false,follow:true}}:{})});
}

export default async function Page({params}:Props){
  const job=await publicJob((await params).slug);
  if(!job)notFound();
  const d=job.published;
  return <div className="job-portal"><div className="p-container">
    <OpportunityNav/>
    <Link className="p-link" href="/opportunities">← All jobs</Link>
    <section className="p-card p-company-intro" aria-labelledby="job-company-name">
      <p className="p-eyebrow">About the company</p>
      <p className="p-company-name" id="job-company-name">{job.company_name}</p>
      <p className="p-content p-muted">{job.company_description}</p>
      {job.company_website&&<a className="p-link" href={job.company_website} target="_blank" rel="noopener noreferrer">Company website →</a>}
    </section>
    <div className="p-topline p-job-heading">
      <div><p className="p-eyebrow">The role</p><h1>{d.title}</h1>
        <div className="p-job-meta"><span>{d.openings??1} {(d.openings??1)===1?'opening':'openings'}</span><span>{d.city}</span><span>{d.workMode}</span><span>{d.employmentType}</span>{d.department&&<span>{d.department}</span>}</div>
      </div>
      {job.accepting?<Link className="p-button primary" href={'/portal/apply/'+job.slug}>I&apos;m interested</Link>:<span className="p-badge">Applications closed</span>}
    </div>
    {job.is_demo&&<p className="p-note"><strong>Demo job.</strong> This fictional role is for testing. Use a provided demo account to apply.</p>}
    <div className="p-detail">
      <section className="p-card p-stack">
        <div><h2>About the role</h2><p className="p-content">{d.description}</p></div>
        <div><h2>What you will bring</h2><p className="p-content">{d.requirements}</p></div>
        <div><h3>Skills</h3>{d.skills.map(s=><span className="p-skill" key={s}>{s}</span>)}</div>
        {d.benefits&&<div><h2>Benefits</h2><p className="p-content">{d.benefits}</p></div>}
      </section>
      <aside className="p-stack"><section className="p-card">
        <h2>At a glance</h2>
        <p>{d.experienceMin}–{d.experienceMax} years of experience</p>
        <p>{d.salaryMin!==null?`₹${d.salaryMin.toLocaleString('en-IN')}–₹${d.salaryMax!.toLocaleString('en-IN')} per ${d.salaryPeriod}`:'Salary discussed with the hiring team'}</p>
        {d.deadline&&<p>Apply by {new Date(d.deadline+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'})}</p>}
        <p className="p-muted">{job.accepting?'Review your profile and saved resume before submitting.':'This posting is no longer accepting new applications.'}</p>
        {job.accepting&&<Link className="p-button primary" href={'/portal/apply/'+job.slug}>I&apos;m interested</Link>}
      </section></aside>
    </div>
  </div></div>;
}
