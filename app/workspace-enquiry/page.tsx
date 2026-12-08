import type { Metadata } from "next";
import Image from "next/image";
import { BRAND } from "@/lib/constants";
import { EnquiryForm } from "./EnquiryForm";
import styles from "./page.module.css";

// Keep this destination out of navigation, the forms directory and the sitemap.
// The printed QR links here, so the embedded form can change without reprinting.
const FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSeBadwx34qet9g-ciiPvgoLiKY8yv7FJTZJCTaXLRWZV8gIMg/viewform";

export const metadata: Metadata = {
  title: "Office Space Enquiry",
  description:
    "Share your workspace requirements with NammaOffice. Find the right office for your business.",
  alternates: { canonical: "/workspace-enquiry" },
  robots: { index: false, follow: false },
};

export default function WorkspaceEnquiryPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Image
          src="/images/logo.png"
          alt="NammaOffice"
          width={2102}
          height={358}
          preload
          className={styles.logo}
        />
        <span className={styles.headerLabel}>Your workspace. Your city.</span>
      </header>

      <main className={styles.main}>
        <div className={styles.intro}>
          <p className={styles.eyebrow}>Office space enquiry</p>
          <h1>Make room for your next chapter.</h1>
          <p className={styles.description}>
            Tell us what your team needs. We’ll help you find a workspace that
            feels right for your business.
          </p>
        </div>

        <section aria-label="Office space enquiry form" className={styles.formSection}>
          {/* Google's supported embed preserves validation, confirmation and the
              original form's linked response sheet. No custom submission proxy. */}
          <EnquiryForm url={FORM_URL} />
          <p className={styles.fallback}>
            Having trouble loading the form?{" "}
            <a href={FORM_URL} target="_blank" rel="noopener noreferrer">
              Open it in a new tab
            </a>.
          </p>
        </section>

        <footer className={styles.footer}>
          <p>Prefer a conversation?</p>
          <a href={`tel:${BRAND.phone.replace(/\s/g, "")}`}>{BRAND.phone}</a>
          <span aria-hidden="true">·</span>
          <a href="/privacy-policy">Privacy policy</a>
        </footer>
      </main>
    </div>
  );
}
