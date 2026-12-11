"use client";

import * as React from "react";
import { Input } from "./ui/input";
import { ApiError, errorText } from "./types";

export function integerError(value: number, label: string, min: number, max: number): string | undefined {
  if (!Number.isInteger(value)) return `${label}: Enter a whole number.`;
  if (value < min || value > max) return `${label}: Enter a number from ${min.toLocaleString("en-IN")} to ${max.toLocaleString("en-IN")}.`;
}

/** Keep the person's exact input until validation; never round or clamp money. */
export function NumberInput({ value, onValueChange, ...props }: Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type"> & { value: number; onValueChange: (value: number) => void }) {
  const [buffer, setBuffer] = React.useState(Number.isFinite(value) ? String(value) : "");
  const parsed = buffer.trim() ? Number(buffer) : NaN;
  if (!Object.is(parsed, value)) setBuffer(Number.isFinite(value) ? String(value) : "");
  return <Input {...props} type="text" inputMode="decimal" value={buffer} onChange={event => {
    const text = event.target.value;
    setBuffer(text);
    onValueChange(text.trim() ? Number(text) : NaN);
  }} />;
}

type Issue = { message: string; field?: string };
type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement;
export function useFormValidation() {
  const [issue, setIssue] = React.useState<Issue | null>(null);
  const id = React.useId(), alert = React.useRef<HTMLDivElement>(null);
  const controls = React.useRef<Record<string, Control | null>>({});
  React.useEffect(() => {
    if (!issue) return;
    const target = (issue.field && controls.current[issue.field]) || alert.current;
    for (let parent = target?.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.setAttribute("open", "");
    }
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: issue.field ? "center" : "start" });
  }, [issue]);
  return {
    issue,
    clear: (field?: string) => setIssue(current => !field || current?.field === field ? null : current),
    invalid: (message: string, field?: string) => setIssue({ message, field }),
    serverError: (error: unknown) => {
      const detail = error instanceof ApiError ? error.detail : null;
      const errors = detail && typeof detail === "object" && "fieldErrors" in detail ? detail.fieldErrors : null;
      const path = errors && typeof errors === "object" ? Object.keys(errors)[0]?.replace(/^(inputs|config)\./, "") : undefined;
      setIssue({ message: errorText(error), field: path });
    },
    field: (field: string) => ({
      ref: (element: Control | null) => { controls.current[field] = element; },
      "aria-invalid": issue?.field === field || undefined,
      "aria-describedby": issue?.field === field ? id : undefined,
    }),
    alert: issue ? <div ref={alert} id={id} tabIndex={-1} role="alert" className="proposal-inline-error sticky top-0 z-10">{issue.message}</div> : null,
  };
}
