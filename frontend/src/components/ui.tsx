import type { ComponentProps, ReactNode } from "react";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const buttonStyles: Record<Variant, string> = {
  primary: "bg-brand-600 text-white hover:bg-brand-700 shadow-sm",
  secondary: "bg-white text-ink-900 ring-1 ring-sand-200 hover:bg-sand-100",
  ghost: "text-brand-700 hover:bg-brand-50",
  danger: "bg-danger-700 text-white hover:opacity-90",
};

export function Button({ variant = "primary", className, ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50",
        buttonStyles[variant],
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx("rounded-card bg-white p-5 ring-1 ring-sand-200", className)}>{children}</section>;
}

export type Tone = "success" | "warning" | "danger" | "neutral" | "brand";
const badgeStyles: Record<Tone, string> = {
  success: "bg-success-100 text-success-700",
  warning: "bg-warning-100 text-warning-700",
  danger: "bg-danger-100 text-danger-700",
  neutral: "bg-sand-100 text-ink-700",
  brand: "bg-brand-50 text-brand-700",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold", badgeStyles[tone])}>{children}</span>;
}

export function Field({ label, help, error, children }: { label: string; help?: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium text-ink-700">{label}</span>
      {children}
      {error ? <span className="text-danger-700">{error}</span> : help ? <span className="text-ink-500">{help}</span> : null}
    </label>
  );
}

export const inputClass =
  "w-full rounded-xl bg-white px-3 py-2.5 text-ink-900 ring-1 ring-sand-200 placeholder:text-sand-400 focus:outline-none focus:ring-2 focus:ring-brand-500 aria-[invalid=true]:ring-danger-700";
