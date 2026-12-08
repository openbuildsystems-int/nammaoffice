"use client";

import { useRef } from "react";
import styles from "./page.module.css";

export function EnquiryForm({ url }: { url: string }) {
  const hasLoaded = useRef(false);

  return (
    <iframe
      src={`${url}?embedded=true`}
      title="NammaOffice office space enquiry form"
      className={styles.form}
      loading="eager"
      onLoad={(event) => {
        // A submission navigates the iframe. Bring Google's resulting page
        // into view without treating a load event as proof of a saved response.
        if (hasLoaded.current) event.currentTarget.scrollIntoView({ block: "start" });
        hasLoaded.current = true;
      }}
    >
      Loading the enquiry form…
    </iframe>
  );
}
