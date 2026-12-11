"use client";

import { useEffect, useRef, useState } from "react";
import { publicFormError, submissionConfirmed } from "@/lib/forms/submission";
import { focusFormElement, scrollToFirstError } from "@/lib/forms/scrollToFirstError";

/** One request at a time; retain all form state until a confirmed success. */
export function usePublicFormSubmission() {
  const formRef = useRef<HTMLFormElement>(null);
  const pending = useRef(false);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [serverError, setServerError] = useState<string | null>(null);

  async function submit(request: () => Promise<Response>) {
    if (pending.current) return;
    if (formRef.current?.querySelector('[data-invalid-upload="true"]')) {
      scrollToFirstError(formRef.current);
      return;
    }
    pending.current = true;
    setServerError(null);
    setStatus("loading");
    try {
      const response = await request();
      const body: unknown = await response.json().catch(() => null);
      if (!submissionConfirmed(response, body)) {
        setServerError(publicFormError(response.status, body));
        setStatus("error");
        return;
      }
      setStatus("success");
    } catch {
      setServerError(publicFormError(0, null));
      setStatus("error");
    } finally {
      pending.current = false;
    }
  }

  return { formRef, pending, status, serverError, submit, clearServerError: () => setServerError(null) };
}

export function PublicFormError({ message }: { message: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (message && ref.current) focusFormElement(ref.current); }, [message]);
  if (!message) return null;
  return <p ref={ref} role="alert" tabIndex={-1} className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 font-sans focus:outline-none focus:ring-2 focus:ring-red-400">{message}</p>;
}
