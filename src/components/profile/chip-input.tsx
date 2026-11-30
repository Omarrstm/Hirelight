"use client";

import { useId, useState } from "react";

type Props = {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  maxLength?: number;
  max?: number;
  tone?: "deep" | "tint";
};

/** Editable chips: type and press Enter (or comma) to add, × to remove. */
export function ChipInput({ label, values, onChange, placeholder = "+ Add", maxLength = 60, max = 100, tone = "tint" }: Props) {
  const [draft, setDraft] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const id = useId();

  function add(raw: string) {
    const value = raw.trim().replace(/\s+/g, " ");
    if (!value) return;
    if (values.some((v) => v.toLowerCase() === value.toLowerCase())) {
      setHint(`“${value}” is already there.`);
      return;
    }
    if (values.length >= max) {
      setHint(`You can add up to ${max}.`);
      return;
    }
    onChange([...values, value.slice(0, maxLength)]);
    setDraft("");
    setHint(null);
  }

  const chip =
    tone === "deep" ? "bg-deep text-white" : "bg-tint text-tint-fg";

  return (
    <div>
      <span className="sr-only" id={`${id}-label`}>
        {label}
      </span>
      <ul aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2 text-[13px] font-medium">
        {values.map((v) => (
          <li key={v} className={`flex items-center gap-1 rounded-full py-1.5 pl-3.5 pr-1.5 ${chip}`}>
            <span>{v}</span>
            <button
              type="button"
              onClick={() => onChange(values.filter((x) => x !== v))}
              aria-label={`Remove ${v}`}
              className="flex h-6 w-6 items-center justify-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100"
            >
              ×
            </button>
          </li>
        ))}
        <li>
          <input
            id={id}
            aria-label={`Add to ${label.toLowerCase()}`}
            value={draft}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(e) => {
              const v = e.target.value;
              if (v.endsWith(",")) add(v.slice(0, -1));
              else setDraft(v);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add(draft);
              }
            }}
            onBlur={() => draft.trim() && add(draft)}
            className="min-h-9 w-36 rounded-full border-[1.5px] border-dashed border-dash bg-transparent px-3.5 text-ink placeholder:text-muted focus:outline-2 focus:outline-accent"
          />
        </li>
      </ul>
      {hint && (
        <p role="status" className="mt-2 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
