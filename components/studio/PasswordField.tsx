"use client";

import { useId, useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: string;
  hint?: string;
};

export function PasswordField({ label, hint, id, disabled, "aria-describedby": describedBy, ...props }: Props) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [visible, setVisible] = useState(false);
  const toggleLabel = `${visible ? "Hide" : "Show"} ${label.toLowerCase()}`;
  const description = [describedBy, hint ? `${inputId}-hint` : undefined].filter(Boolean).join(" ") || undefined;

  return (
    <div className="studio-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="studio-password">
        <input {...props} id={inputId} type={visible ? "text" : "password"} disabled={disabled} aria-describedby={description} autoCapitalize="none" spellCheck={false} />
        <button
          type="button"
          className="studio-password-toggle"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-controls={inputId}
          aria-pressed={visible}
          disabled={disabled}
          onClick={() => setVisible(shown => !shown)}
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {hint && <small id={`${inputId}-hint`}>{hint}</small>}
    </div>
  );
}
