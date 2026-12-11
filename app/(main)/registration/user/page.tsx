import { pageMetadata } from "@/lib/seo";
import type { Metadata } from "next";
import { UserRegistrationForm } from "@/components/forms/UserRegistrationForm";
import { ZohoFormEmbed } from "@/components/forms/ZohoFormEmbed";
import { FormPageShell } from "@/components/sections/FormPageShell";
import { embedUrlFor } from "@/lib/forms/mode";

export const metadata: Metadata = pageMetadata({
  title: "User Registration",
  description: "Register as a NammaOffice member or visitor. Quick onboarding for access to our network of centres.",
  path: "/registration/user",
  robots: { index: false, follow: true },
});

export default function UserRegistrationPage() {
  const embed = embedUrlFor("user");
  return (
    <FormPageShell
      eyebrow="Forms"
      title="User Registration"
      subtitle="Onboarding for members & visitors."
      intro="Tell us a few details so we can get your access set up. This information is used only for membership KYC and on-site identification - never shared with third parties."
    >
      {embed ? (
        <ZohoFormEmbed url={embed} title="User Registration" />
      ) : (
        <UserRegistrationForm />
      )}
    </FormPageShell>
  );
}
