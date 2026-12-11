import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Download, MapPin, BriefcaseBusiness, Mail, Phone, FileText } from "lucide-react";
import { publicEntry } from "@/lib/studio/public";
import { pageMetadata } from "@/lib/seo";
import { experienceLabel, initials } from "@/lib/opportunities";
import styles from "@/components/opportunities/opportunities.module.css";
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const entry = await publicEntry("opportunity", (await params).slug);
  if (!entry) return { title: "Profile not found" };
  return pageMetadata({ title: `${entry.data.title} — ${entry.data.opportunity.headline}`, description: entry.data.excerpt, path: `/opportunities/${entry.data.slug}`, robots: { index: false, follow: false } });
}
export default async function CandidatePage({ params }: Props) {
  const { slug } = await params, entry = await publicEntry("opportunity", slug);
  if (!entry) notFound();
  const { data } = entry, candidate = data.opportunity;
  if (slug !== data.slug) permanentRedirect(`/opportunities/${data.slug}`);
  return <div className={`${styles.page} ${styles.profilePage}`}><div className={styles.container}>
    <Link className={styles.back} href="/opportunities/talent#talent"><ArrowLeft size={17} />Browse talent</Link>
    {candidate.sample && <p className={styles.sampleNotice}>Fictional sample profile — for preview only. This person is not an available candidate.</p>}
    <div className={styles.profileLayout}><article>
      <header className={styles.profileHeader}><span className={`${styles.avatar} ${styles.largeAvatar}`} aria-hidden="true">{initials(data.title)}</span><div><p className={styles.eyebrow}>{data.category}</p><h1>{data.title}</h1><p className={styles.profileRole}>{candidate.headline}</p></div></header>
      <div className={styles.profileFacts}><span><MapPin size={17} />{candidate.city}</span><span><BriefcaseBusiness size={17} />{experienceLabel(candidate.experienceYears)}</span><span>{candidate.workMode}</span><span>{candidate.employmentType}</span></div>
      <section className={styles.profileSection}><h2>Meet {data.title.split(" ")[0]}.</h2><p>{data.excerpt}</p></section>
      <section className={styles.profileSection}><h2>Skills & expertise</h2><ul className={styles.tags}>{candidate.skills.map(skill => <li key={skill}>{skill}</li>)}</ul></section>
      {[["Professional experience", candidate.experience], ["Education & qualifications", candidate.education], ["Languages", candidate.languages.join(" · ")]].filter(([, text]) => text).map(([label, text]) => <section className={styles.profileSection} key={label}><h2>{label}</h2><p className={styles.preline}>{text}</p></section>)}
      {(candidate.linkedin || candidate.portfolio) && <section className={styles.profileSection}><h2>More about their work</h2><div className={styles.profileLinks}>{candidate.linkedin && <a href={candidate.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn<ArrowUpRight size={17} /></a>}{candidate.portfolio && <a href={candidate.portfolio} target="_blank" rel="noopener noreferrer">Portfolio<ArrowUpRight size={17} /></a>}</div></section>}
    </article><aside className={styles.profileSidebar}><div className={styles.resumeCard}><FileText size={30} strokeWidth={1.3} /><h2>The full picture.</h2><p>Explore {data.title.split(" ")[0]}’s experience, qualifications, and professional background.</p><a className={styles.download} href={`/api/public/opportunities/${entry.id}/resume`}><Download size={18} />Download resume <span>PDF</span></a>{candidate.availability && <div className={styles.availability}><span>Availability</span><strong>{candidate.availability}</strong></div>}<small>Profile curated by the NammaOffice team.</small></div>
    {(candidate.email || candidate.phone) && <div className={styles.contactCard}><h2>Contact details</h2>{candidate.email && <a href={`mailto:${candidate.email}`}><Mail size={16} />{candidate.email}</a>}{candidate.phone && <a href={`tel:${candidate.phone.replace(/[^+\d]/g, "")}`}><Phone size={16} />{candidate.phone}</a>}</div>}
    <p className={styles.updated}>Updated {new Date(entry.published_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p></aside></div>
  </div></div>;
}
