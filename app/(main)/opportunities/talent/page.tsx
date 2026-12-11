import type { Metadata } from "next";
import Link from "next/link";
import { OpportunityNav } from "@/components/portal/OpportunityNav";
import "@/components/portal/portal.css";
import filtersStyle from "@/components/portal/DirectoryFilters.module.css";
import { ArrowRight, ArrowLeft, Search, FileText, SlidersHorizontal } from "lucide-react";
import { pageMetadata } from "@/lib/seo";
import { requireTalentStaff } from "@/lib/studio/opportunity-access";
import { opportunityDirectory, opportunityOptions } from "@/lib/studio/opportunities";
import { opportunityFilters, opportunityHref, OPPORTUNITY_PAGE_SIZE, workModes } from "@/lib/opportunities";
import { CandidateCard } from "@/components/opportunities/CandidateCard";
import styles from "@/components/opportunities/opportunities.module.css";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  await requireTalentStaff();
  const filters = opportunityFilters(await searchParams);
  const canonicalPage = filters.page > 1 ? (await opportunityDirectory(filters)).page : 1;
  return pageMetadata({ title: "Opportunities | Staff talent directory", description: "Private curated talent directory for authorised NammaOffice staff.", path: opportunityHref(filters, canonicalPage), robots: { index: false, follow: false } });
}
export default async function OpportunitiesPage({ searchParams }: Props) {
  const filters = opportunityFilters(await searchParams);
  const [directory, options] = await Promise.all([opportunityDirectory(filters), opportunityOptions()]);
  const filtered = Boolean(filters.q || filters.city || filters.category || filters.mode);
  const start = directory.total ? (directory.page - 1) * OPPORTUNITY_PAGE_SIZE + 1 : 0;
  const pageNumbers = [...new Set([1, directory.page - 1, directory.page, directory.page + 1, directory.pages])].filter(page => page >= 1 && page <= directory.pages).sort((a, b) => a - b);
  return <div className={styles.page}><div className="job-portal"><div className="p-directory-toolbar"><OpportunityNav active="talent"/></div></div>
    <section className={styles.hero} aria-labelledby="opportunities-heading"><div className={styles.container}>
      <p className={styles.eyebrow}>The NammaOffice community / Opportunities</p>
      <div className={styles.heroGrid}><div><h1 id="opportunities-heading">Your next great hire<br />{' '}<em>could be right here.</em></h1><p className={styles.intro}>Good teams start with good people. Discover professionals curated by the NammaOffice team, explore their experience, and find the skills your business needs.</p><a className={styles.heroLink} href="#talent">Meet the talent<ArrowRight size={18} aria-hidden="true" /></a></div>
        <aside className={styles.heroNote}><FileText size={30} strokeWidth={1.3} aria-hidden="true" /><h2>People. Skills.<br />Possibilities.</h2><p>One place to explore profiles and resumes, at your own pace.</p><span>Curated by NammaOffice</span></aside>
      </div>
    </div></section>
    <section id="talent" className={`${styles.container} ${styles.directory}`} aria-labelledby="talent-heading">
      <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>Find your next team member</p><h2 id="talent-heading">Meet the talent.</h2></div><p>Explore the person behind the resume.</p></div>
      <form key={opportunityHref(filters)} action="/opportunities/talent#talent" method="get" className={filtersStyle.filters} aria-label="Filter candidates">
        <label className={filtersStyle.search}><span>Search people or skills</span><div className={filtersStyle.searchInput}><Search size={18} aria-hidden="true" /><input name="q" type="search" defaultValue={filters.q} maxLength={100} placeholder="Name, role, or skill…" /></div></label>
        <label><span>City</span><select name="city" defaultValue={filters.city}><option value="">All cities</option>{[...new Set([...options.cities, filters.city].filter(Boolean))].map(city => <option key={city}>{city}</option>)}</select></label>
        <label><span>Field of work</span><select name="category" defaultValue={filters.category}><option value="">All fields</option>{[...new Set([...options.categories, filters.category].filter(Boolean))].map(category => <option key={category}>{category}</option>)}</select></label>
        <label><span>Work arrangement</span><select name="mode" defaultValue={filters.mode}><option value="">All arrangements</option>{workModes.map(mode => <option key={mode}>{mode}</option>)}</select></label>
        <button className={filtersStyle.submit} type="submit"><SlidersHorizontal size={17} aria-hidden="true" />Find talent</button>
      </form>
      <div className={styles.results}><p>{directory.total ? <>Showing <strong>{start}–{Math.min(directory.page * OPPORTUNITY_PAGE_SIZE, directory.total)}</strong> of <strong>{directory.total}</strong> profiles</> : "No profiles to show"}</p>{filtered && <Link href="/opportunities/talent#talent">Clear filters</Link>}</div>
      {directory.items.some(entry => entry.data.opportunity.sample) && <p className={styles.sampleNotice}>Preview directory — profiles marked “Sample profile” are fictional demonstrations, not available candidates.</p>}
      {directory.items.length ? <div className={styles.grid}>{directory.items.map(entry => <CandidateCard entry={entry} key={entry.id} />)}</div> : <div className={styles.empty}><Search size={32} strokeWidth={1.3} aria-hidden="true" /><h3>{filtered ? "No profiles match just yet." : "Good people are on their way."}</h3><p>{filtered ? "Try another skill, a different city, or a broader search." : "Our team is curating candidate profiles. Visit again soon to discover people for your next opening."}</p>{filtered && <Link href="/opportunities/talent#talent">Browse all profiles<ArrowRight size={16} /></Link>}</div>}
      {directory.pages > 1 && <nav className={styles.pagination} aria-label="Candidate pages">{directory.page > 1 ? <Link href={`${opportunityHref(filters, directory.page - 1)}#talent`} rel="prev"><ArrowLeft size={16} />Previous</Link> : <span aria-disabled="true">Previous</span>}<div>{pageNumbers.map((page, index) => <span key={page}>{index > 0 && page - pageNumbers[index - 1] > 1 && <span className={styles.ellipsis}>…</span>}<Link href={`${opportunityHref(filters, page)}#talent`} aria-label={`Page ${page}`} aria-current={page === directory.page ? "page" : undefined}>{page}</Link></span>)}</div>{directory.page < directory.pages ? <Link href={`${opportunityHref(filters, directory.page + 1)}#talent`} rel="next">Next<ArrowRight size={16} /></Link> : <span aria-disabled="true">Next</span>}</nav>}
      <div className={styles.directoryFooter}><FileText size={21} aria-hidden="true" /><p>Every profile brings together professional details, skills, and a resume. Open a profile to see the full picture.</p></div>
    </section>
  </div>;
}
