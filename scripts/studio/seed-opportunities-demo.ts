import "./env";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { entryDataSchema } from "../../lib/studio/validation";
import { workModes, type OpportunityDetails } from "../../lib/opportunities";

if (!process.argv.includes("--verification")) throw new Error("Pass --verification to seed fictional profiles into the isolated local verification database only.");
const config = JSON.parse(await readFile(".local/verification.json", "utf8"));
const url = new URL(config.databaseURL), origin = new URL(config.baseURL);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_") || !["127.0.0.1", "localhost"].includes(origin.hostname)) throw new Error("Fictional profiles are restricted to the local verification database.");
process.env.DATABASE_URL = config.databaseURL; process.env.BETTER_AUTH_URL = config.baseURL; process.env.CMS_MAIL_MODE = "local";
const { query, pool } = await import("../../lib/studio/db");
const { saveEntry, entryAction } = await import("../../lib/studio/entries");
const { uploadResume } = await import("../../lib/studio/opportunity-files");
const [actor] = await query<import("../../lib/studio/access").Actor>('SELECT id,name,email,role,modules FROM "user" WHERE id=$1', [config.users.admin.id]);
if (!actor) throw new Error("Verification administrator is missing.");
const profiles: [string, string, string, string, number, string[], string][] = [
  ["Kavya Raman", "Product designer", "Design", "Coimbatore", 4, ["Figma", "User research", "Prototyping", "Design systems"], "Turns complex product requirements into clear, thoughtful experiences. Enjoys working closely with engineering teams and talking to the people who use what she designs."],
  ["Arjun Selvam", "Full-stack developer", "Engineering", "Salem", 3, ["React", "Node.js", "PostgreSQL", "TypeScript"], "Builds web applications from the first interface to the final API. Comfortable with small teams, practical technical decisions, and taking a feature all the way to release."],
  ["Meera Krishnan", "Finance & accounts executive", "Finance", "Trichy", 5, ["Tally", "GST", "Reconciliation", "Excel"], "Keeps financial records organised and reporting on time. Experienced in day-to-day accounts, reconciliation, and helping growing teams make sense of their numbers."],
  ["Mohamed Farhan", "Digital marketing specialist", "Marketing", "Tirupur", 3, ["SEO", "Content strategy", "Google Analytics", "Email marketing"], "Connects useful content with the right audience. Works across search, email, and campaign reporting, with a practical approach to learning what performs."],
  ["Nivetha Kumar", "People operations associate", "Human resources", "Salem", 2, ["Recruitment", "Onboarding", "HR operations", "Employee engagement"], "Helps teams create a welcoming employee experience. Brings an organised approach to hiring coordination, onboarding, and the everyday details of people operations."],
  ["Pranav Subramani", "Data analyst", "Data & analytics", "Coimbatore", 2, ["SQL", "Power BI", "Python", "Excel"], "Finds useful patterns in business data and translates them into clear reports. Enjoys cleaning messy datasets, building dashboards, and answering practical business questions."],
  ["Divya Senthil", "Customer success specialist", "Customer success", "Trichy", 4, ["Customer onboarding", "CRM", "Account management", "Communication"], "Helps customers get comfortable with products and stay successful over time. Brings patient communication, dependable follow-through, and a structured approach to accounts."],
  ["Sanjay Murugan", "Frontend developer", "Engineering", "Erode", 1, ["React", "CSS", "JavaScript", "Accessibility"], "Creates responsive interfaces with attention to accessibility and everyday usability. Looking to contribute to a product team that cares about the details of the web."],
  ["Janani Raj", "Operations coordinator", "Operations", "Tirupur", 6, ["Vendor coordination", "Process improvement", "Scheduling", "Excel"], "Keeps daily operations moving through clear processes and reliable coordination. Comfortable working across vendors, schedules, and teams with different priorities."],
  ["Harish Venkatesan", "Business development executive", "Sales", "Salem", 3, ["B2B sales", "Lead research", "CRM", "Presentations"], "Builds relationships with prospective customers through thoughtful research and clear conversations. Enjoys understanding a business need and finding a useful fit."],
  ["Aishwarya Mohan", "Content writer", "Marketing", "Coimbatore", 2, ["Copywriting", "Editorial planning", "SEO writing", "Research"], "Writes clear, useful content for brands and products. Works across web copy, articles, and editorial planning, with a preference for simple language and strong research."],
  ["Karthik Mani", "QA engineer", "Engineering", "Trichy", 4, ["Playwright", "API testing", "Test planning", "Postman"], "Helps product teams release with confidence. Combines exploratory testing with dependable automated checks and communicates issues with clear reproduction steps."],
  ["Priya Anand", "Graphic designer", "Design", "Salem", 3, ["Illustrator", "Photoshop", "Brand identity", "Print design"], "Creates visual identities and communication materials for growing businesses. Comfortable taking a design from the early concept through to print or digital delivery."],
  ["Rohit Sivaraman", "Backend engineer", "Engineering", "Coimbatore", 5, ["Python", "Django", "PostgreSQL", "REST APIs"], "Builds dependable services and data workflows. Brings experience with API design, database modelling, and maintaining applications as a business grows."],
  ["Fathima Noor", "Talent acquisition specialist", "Human resources", "Erode", 4, ["Sourcing", "Interview coordination", "ATS", "Stakeholder management"], "Connects hiring teams with relevant candidates through careful sourcing and consistent communication. Enjoys making the recruitment process clear for everyone involved."],
  ["Deepak Rajan", "Supply chain executive", "Operations", "Tirupur", 3, ["Inventory planning", "Procurement", "Vendor management", "Reporting"], "Supports reliable purchasing and inventory processes. Works closely with vendors and internal teams to keep information current and day-to-day delivery organised."],
  ["Shalini Prakash", "Junior software developer", "Engineering", "Salem", 0, ["Java", "SQL", "HTML", "Git"], "An early-career developer with project experience in web applications and relational databases. Keen to learn through real product work and constructive code reviews."],
  ["Vignesh Balan", "Performance marketing analyst", "Marketing", "Trichy", 4, ["Google Ads", "Campaign analysis", "Looker Studio", "Conversion tracking"], "Combines campaign management with careful reporting. Enjoys testing ideas, checking measurement quality, and turning results into clear next steps."],
  ["Ananya Srinivas", "UX researcher", "Design", "Coimbatore", 3, ["User interviews", "Usability testing", "Synthesis", "Journey mapping"], "Brings customer perspectives into product decisions. Plans research, listens carefully, and turns observations into useful findings for design and product teams."],
  ["Bharath Chandran", "Accounts assistant", "Finance", "Erode", 1, ["Bookkeeping", "Excel", "Tally", "Invoice processing"], "Supports accurate records and orderly accounts processes. Looking to grow within a finance team through bookkeeping, invoice work, and regular reconciliation."],
  ["Ramya Gopal", "Project coordinator", "Operations", "Trichy", 5, ["Project tracking", "Documentation", "Team coordination", "Jira"], "Helps teams keep projects moving with clear plans, documentation, and regular follow-ups. Comfortable balancing details while keeping the overall outcome in view."],
  ["Surya Narayanan", "Mobile app developer", "Engineering", "Salem", 3, ["Flutter", "Dart", "Firebase", "REST APIs"], "Builds practical mobile experiences across platforms. Enjoys turning a product idea into responsive screens, dependable integrations, and a usable release."],
  ["Lakshmi Devi", "Customer support executive", "Customer success", "Tirupur", 2, ["Customer communication", "Ticketing", "Troubleshooting", "Documentation"], "Supports customers with patient explanations and clear follow-through. Comfortable identifying recurring questions and improving the guidance a team shares."],
  ["Dinesh Kumar", "Sales operations analyst", "Sales", "Coimbatore", 4, ["CRM reporting", "Excel", "Pipeline analysis", "Data quality"], "Helps sales teams work with cleaner information and clearer reporting. Enjoys improving routine processes and making pipeline data easier to understand."],
];
try {
  let created = 0;
  for (const [i, [name, headline, category, city, years, skills, summary]] of profiles.entries()) {
    const slug = `sample-${name.toLowerCase().replaceAll(" ", "-")}`;
    if ((await query("SELECT id FROM studio_entries WHERE kind='opportunity' AND draft->>'slug'=$1", [slug])).length) continue;
    const details: Partial<OpportunityDetails> = { headline, city, experienceYears: years, skills, workMode: workModes[i % workModes.length], employmentType: "Full-time", availability: "Sample availability only", sample: true, languages: ["Tamil", "English"], experience: years ? `${headline} — example professional background\n${years} years of illustrative experience working on ${skills.slice(0, 2).join(" and ").toLowerCase()}.\n\nThis is a fictional profile for demonstrating the directory. No actual employment history is represented.` : "Early-career sample profile with illustrative project experience. This is fictional demonstration data.", education: "Example qualification relevant to the field of work.\nThis fictional profile does not represent an actual graduate or institution." };
    const data = entryDataSchema.parse({ title: name, slug, excerpt: summary, category, opportunity: details });
    let entry = await saveEntry(actor, { id: randomUUID(), kind: "opportunity", version: 0, data });
    const pdf = await PDFDocument.create(), page = pdf.addPage([595, 842]), font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    pdf.setTitle(`${name} - FICTIONAL SAMPLE RESUME`);
    page.drawText("FICTIONAL SAMPLE - NOT AN AVAILABLE CANDIDATE", { x: 42, y: 785, size: 11, font: bold, color: rgb(.65, .23, .17) });
    page.drawText(name, { x: 42, y: 725, size: 28, font: bold });
    page.drawText(headline, { x: 42, y: 690, size: 16, font });
    page.drawText(`${city} | ${years} years | ${details.workMode}`, { x: 42, y: 655, size: 11, font });
    page.drawText("Professional summary", { x: 42, y: 600, size: 15, font: bold });
    page.drawText(summary, { x: 42, y: 575, size: 11, font, maxWidth: 500, lineHeight: 18 });
    page.drawText("Skills", { x: 42, y: 470, size: 15, font: bold });
    page.drawText(skills.join(" / "), { x: 42, y: 445, size: 11, font, maxWidth: 500, lineHeight: 18 });
    page.drawText("Created only to demonstrate the NammaOffice Opportunities module.", { x: 42, y: 100, size: 10, font });
    page.drawText("Replace this sample with approved candidate details before a public release.", { x: 42, y: 82, size: 10, font });
    const upload = await uploadResume(actor, entry.id, new File([new Uint8Array(await pdf.save())], `${slug}-resume.pdf`, { type: "application/pdf" }));
    entry = await saveEntry(actor, { id: entry.id, kind: "opportunity", version: entry.version, data: { ...data, opportunity: { ...data.opportunity, resumeId: upload.id } } });
    await entryAction(actor, entry.id, entry.version, "publish"); created++;
  }
  console.log(`Created ${created} clearly labelled fictional profiles and PDFs in the isolated local preview.`);
} finally { await pool.end(); }
