import Link from "next/link";
import { ArrowUpRight, MapPin, BriefcaseBusiness } from "lucide-react";
import type { PublicEntry } from "@/lib/studio/public";
import { experienceLabel, initials } from "@/lib/opportunities";
import styles from "./opportunities.module.css";

export function CandidateCard({ entry }: { entry: PublicEntry }) {
  const { data } = entry, candidate = data.opportunity;
  return <article className={styles.card}>
    <div className={styles.cardTop}><span className={styles.avatar} aria-hidden="true">{initials(data.title)}</span><span className={styles.category}>{candidate.sample ? "Sample profile" : data.category}</span></div>
    <h3><Link href={`/opportunities/${data.slug}`}>{data.title}</Link></h3>
    <p className={styles.role}>{candidate.headline}</p>
    <div className={styles.cardFacts}><span><MapPin size={14} aria-hidden="true" />{candidate.city}</span><span><BriefcaseBusiness size={14} aria-hidden="true" />{experienceLabel(candidate.experienceYears)}</span></div>
    <p className={styles.summary}>{data.excerpt}</p>
    <ul className={styles.tags} aria-label="Skills">{candidate.skills.slice(0, 3).map(skill => <li key={skill}>{skill}</li>)}{candidate.skills.length > 3 && <li>+{candidate.skills.length - 3} more</li>}</ul>
    <div className={styles.cardBottom}><span>{candidate.workMode} · {candidate.employmentType}</span><Link href={`/opportunities/${data.slug}`} aria-label={`View ${data.title}’s profile`}>View profile<ArrowUpRight size={17} aria-hidden="true" /></Link></div>
  </article>;
}
