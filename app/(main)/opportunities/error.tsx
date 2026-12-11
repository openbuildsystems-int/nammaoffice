"use client";
import styles from "@/components/opportunities/opportunities.module.css";
export default function Error({ reset }: { reset: () => void }) { return <div className={`${styles.page} ${styles.profilePage}`}><div className={`${styles.container} ${styles.empty}`}><h1>Profiles couldn’t load.</h1><p>Please try again in a moment.</p><button type="button" className={styles.apply} onClick={reset}>Try again</button></div></div>; }
