import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ArrowRight, Phone, Check } from "lucide-react";
import { BRAND } from "@/lib/constants";
import styles from "./initiatives.module.css";

const initiatives = {
  sherise: {
    name: "SheRise", descriptor: "Workspaces for Women", logo: "/images/explore/sherise-logo.webp", logoWidth: 1600, logoHeight: 640,
    eyebrow: "Space to build. A community to belong.", title: "Your ambition.", accent: "Your space to grow.",
    intro: "For the business you’re building, the career you’re growing, and the ideas you’re ready to begin. SheRise is NammaOffice’s workspace initiative for women to work, connect, and lead.",
    cta: "Explore your workspace", message: "Hello NammaOffice, I’d like to know more about SheRise workspaces for women and arrange a visit.",
    hero: "/images/explore/sherise-workspace.webp", heroAlt: "AI concept of a SheRise workspace with pale oak desks, a blush feature wall and a glass meeting room",
    image: "/images/explore/sherise-community.webp", imageAlt: "AI illustration of women professionals collaborating in a warm, light-filled workspace",
    line: "Build. Lead. Rise.", lineCaption: "A NammaOffice initiative for women at work",
    storyEyebrow: "Make room for what comes next", storyTitle: "A working day\nthat feels like yours.",
    story: "Some days call for deep focus. Others need a fresh perspective, a conversation, or a place to meet. SheRise brings those possibilities together in a professional workspace centred on women.",
    storySecond: "Whether you’re an independent professional, a founder starting out, or a small team finding your rhythm, start with a space that supports the way you want to work.",
    audiences: ["Founders & entrepreneurs", "Independent professionals", "Women-led teams", "Professionals returning to work"],
    featureTitle: "A little more room\nfor your big plans.",
    features: [
      ["01", "Find your focus", "Create a clear boundary between home and work, with a professional setting for the tasks that need your attention."],
      ["02", "Bring your ideas together", "Plan your next step, welcome a client, or work through a project with your team. Discuss the workspace and meeting options that suit your day."],
      ["03", "Grow alongside others", "Share a working environment with other women building businesses and careers. Make space for conversations, connections, and new perspectives."],
    ],
    processTitle: "Your next chapter starts with a visit.",
    steps: [["Tell us about your work", "Let us know your city, team size, and the kind of workspace you have in mind."], ["Explore the possibilities", "Our team will share current locations, available workspace options, and pricing."], ["Find your fit", "Arrange a visit, ask your questions, and choose what works for you."]],
    questions: [["Who is SheRise for?", "SheRise is a workspace initiative for women, including founders, freelancers, independent professionals, and teams. Talk to us about your working needs and we’ll help you explore the right option."], ["Where can I find a SheRise workspace?", "Contact the NammaOffice team with your preferred city. We’ll share the current locations and availability before you plan a visit."], ["Can I visit before choosing a workspace?", "Yes. Get in touch to arrange a visit and discuss workspace options, facilities, and pricing with our team."]],
    closing: "Make space for\nyour next chapter.", closingText: "Tell us what you’re working towards. We’ll help you explore SheRise.", other: "ishoot", otherName: "iShoot — Podcast Studio",
  },
  ishoot: {
    name: "iShoot", descriptor: "Podcast Studio", logo: "/images/explore/ishoot-logo.svg", logoWidth: 920, logoHeight: 300,
    eyebrow: "Podcasts. Stories. Live commerce.", title: "Good conversations.", accent: "Worth recording.",
    intro: "Your ideas deserve to be heard. iShoot is NammaOffice’s podcast and live commerce studio initiative — a space for thoughtful conversations, brand stories, and creators finding their voice.",
    cta: "Plan your studio session", message: "Hello NammaOffice, I’d like to enquire about iShoot Podcast Studio. Please share the available locations, session options and pricing.",
    hero: "/images/explore/ishoot-studio.webp", heroAlt: "AI concept of the iShoot podcast studio with a warm timber set, microphones and comfortable seating",
    image: "/images/explore/ishoot-conversation.webp", imageAlt: "AI illustration of a host and guest recording a conversation in a warm podcast studio",
    line: "A space for your voice.", lineCaption: "Podcasts & live commerce by NammaOffice",
    storyEyebrow: "From an idea to a conversation", storyTitle: "You bring the story.\nLet’s make room for it.",
    story: "A conversation with a founder. A deep dive into your craft. A product story told in your own words. iShoot gives your next recording a dedicated place to begin.",
    storySecond: "Share your format and the outcome you have in mind. The NammaOffice team will help you understand the available studio setup, session options, and what to prepare before you arrive.",
    audiences: ["Podcasters & interviewers", "Founders & business teams", "Creators & educators", "Brands & live sellers"],
    featureTitle: "One space.\nSo many stories.",
    features: [
      ["01", "Podcasts & interviews", "Make room for unhurried conversations, expert interviews, and episodes your audience will want to return to."],
      ["02", "Founder & brand stories", "Introduce the people behind your business. Share your journey, explain your work, or record a conversation with your team."],
      ["03", "Live commerce & product stories", "Put your product in the conversation. Discuss a studio session for demonstrations, explainers, and live selling content."],
    ],
    processTitle: "A good session starts with a simple plan.",
    steps: [["Share the idea", "Tell us your format, number of speakers, preferred date, and the kind of content you’re making."], ["Confirm the setup", "We’ll discuss studio availability, equipment, session duration, pricing, and any support you need."], ["Come ready to create", "Bring your talking points, guests, and products. Confirm your recording and delivery requirements with the team before the session."]],
    questions: [["What can I create at iShoot?", "Talk to us about podcasts, interviews, founder conversations, brand content, product demonstrations, and live commerce. The team will confirm the setup available for your format."], ["Do I need previous recording experience?", "You can enquire even if this is your first session. Tell the team what you want to create so they can explain the process and confirm the support available."], ["What is included in a session?", "Equipment, recording support, editing, deliverables, and session duration should be agreed when you enquire. The team will share the available options and pricing for your project."]],
    closing: "Your next story\nstarts here.", closingText: "Tell us what you want to create. Let’s plan your iShoot session.", other: "sherise", otherName: "SheRise — Workspaces for Women",
  },
} as const;

export function InitiativePage({ initiative }: { initiative: keyof typeof initiatives }) {
  const content = initiatives[initiative], enquiry = `https://wa.me/${BRAND.whatsapp}?text=${encodeURIComponent(content.message)}`;
  return <div className={`${styles.page} ${initiative === "sherise" ? styles.sherise : styles.ishoot}`}>
    <section className={`${styles.container} ${styles.hero}`}>
      <div className={styles.heroCopy}><p className={styles.kicker}>A NammaOffice initiative</p><div className={styles.logo}><Image src={content.logo} alt={`${content.name} — ${content.descriptor}`} width={content.logoWidth} height={content.logoHeight} unoptimized={initiative === "ishoot"} /></div><p className={styles.eyebrow}>{content.eyebrow}</p><h1>{content.title}<br /><em>{content.accent}</em></h1><p className={styles.intro}>{content.intro}</p><a href={enquiry} className={styles.button} target="_blank" rel="noopener noreferrer">{content.cta}<ArrowUpRight size={18} /></a><span className={styles.ctaNote}>Start a conversation with our team</span></div>
      <figure className={styles.heroImage}><Image src={content.hero} alt={content.heroAlt} fill sizes="(max-width: 800px) 100vw, 55vw" preload /><figcaption>AI visualisation · {content.name}</figcaption><div className={styles.imageLabel} aria-hidden="true"><span>{content.descriptor}</span><span>by NammaOffice</span></div></figure>
    </section>
    <div className={styles.statement}><div className={styles.container}><p>{content.line}</p><span>{content.lineCaption}</span></div></div>
    <section className={`${styles.container} ${styles.story}`}>
      <figure className={styles.storyImage}><Image src={content.image} alt={content.imageAlt} fill sizes="(max-width: 800px) 100vw, 45vw" /><figcaption>AI-generated concept imagery</figcaption></figure>
      <div className={styles.storyCopy}><p className={styles.eyebrow}>{content.storyEyebrow}</p><h2>{content.storyTitle}</h2><p>{content.story}</p><p>{content.storySecond}</p><ul>{content.audiences.map(audience => <li key={audience}><Check size={15} aria-hidden="true" />{audience}</li>)}</ul></div>
    </section>
    <section className={styles.features}><div className={styles.container}><div className={styles.featureHeading}><p className={styles.eyebrow}>Made for what you do</p><h2>{content.featureTitle}</h2></div><div className={styles.featureList}>{content.features.map(([number, title, text]) => <article key={number}><span>{number}</span><div><h3>{title}</h3><p>{text}</p></div><ArrowUpRight size={20} aria-hidden="true" /></article>)}</div></div></section>
    <section className={`${styles.container} ${styles.process}`}><div><p className={styles.eyebrow}>Let’s get started</p><h2>{content.processTitle}</h2><a href={enquiry} className={styles.textLink} target="_blank" rel="noopener noreferrer">Talk to the team<ArrowRight size={18} /></a></div><ol>{content.steps.map(([title, text], i) => <li key={title}><span>{String(i + 1).padStart(2, "0")}</span><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol></section>
    <section className={`${styles.container} ${styles.faq}`} aria-labelledby="initiative-questions"><div><p className={styles.eyebrow}>A few helpful details</p><h2 id="initiative-questions">Before you begin.</h2></div><div>{content.questions.map(([question, answer]) => <article key={question}><h3>{question}</h3><p>{answer}</p></article>)}</div></section>
    <section className={styles.closing}><div className={styles.container}><div><p className={styles.eyebrow}>{content.name} / {content.descriptor}</p><h2>{content.closing}</h2><p>{content.closingText}</p></div><div className={styles.closingActions}><a href={enquiry} className={styles.button} target="_blank" rel="noopener noreferrer">{content.cta}<ArrowUpRight size={18} /></a><a href={`tel:${BRAND.phone.replace(/\s/g, "")}`} className={styles.phone}><Phone size={15} />{BRAND.phone}</a></div></div></section>
    <nav className={`${styles.container} ${styles.other}`} aria-label="More from NammaOffice"><span>More from NammaOffice</span><Link href={`/${content.other}`}>{content.otherName}<ArrowUpRight size={16} /></Link><Link href="/opportunities">Opportunities<ArrowUpRight size={16} /></Link></nav>
  </div>;
}
