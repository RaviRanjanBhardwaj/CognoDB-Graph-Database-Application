import Link from "next/link";
import type { ReactNode } from "react";
import type { Severity } from "@/lib/types";
import { RISK_BAND_LABEL, riskBand } from "@/lib/risk";

/* ---------------------------------------------------------------- *
 * Layout primitives
 * ---------------------------------------------------------------- */

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-border bg-surface ${className}`}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold tracking-wide text-ink uppercase">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-sm text-ink-muted">{description}</p>
        )}
      </div>
      {action}
    </header>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  meta,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  meta?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {eyebrow && (
        <p className="text-xs font-semibold tracking-widest text-ink-faint uppercase">
          {eyebrow}
        </p>
      )}
      <h1 className="mt-1 font-mono text-2xl font-semibold break-all text-ink sm:text-3xl">
        {title}
      </h1>
      {description && (
        <p className="mt-2 max-w-3xl text-ink-muted">{description}</p>
      )}
      {meta && <div className="mt-3 flex flex-wrap gap-2">{meta}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- *
 * Badges
 * ---------------------------------------------------------------- */

const SEVERITY_STYLE: Record<Severity, string> = {
  CRITICAL: "bg-critical-soft text-critical",
  HIGH: "bg-high-soft text-high",
  MODERATE: "bg-moderate-soft text-moderate",
  LOW: "bg-low-soft text-low",
};

export function SeverityBadge({
  severity,
  cvss,
}: {
  severity: Severity;
  cvss?: number;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold tracking-wide ${SEVERITY_STYLE[severity]}`}
    >
      {severity}
      {cvss != null && (
        <span className="font-mono opacity-80">{cvss.toFixed(1)}</span>
      )}
    </span>
  );
}

export function Chip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "safe" | "warn";
}) {
  const tones = {
    neutral: "bg-surface-muted text-ink-muted",
    accent: "bg-accent-soft text-accent",
    safe: "bg-safe-soft text-safe",
    warn: "bg-high-soft text-high",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function RiskBadge({ score }: { score: number }) {
  const band = riskBand(score);
  const styles = {
    clear: "bg-safe-soft text-safe",
    low: "bg-low-soft text-low",
    elevated: "bg-high-soft text-high",
    severe: "bg-critical-soft text-critical",
  };
  return (
    <span
      className={`inline-flex items-baseline gap-2 rounded-md px-2.5 py-1 text-xs font-semibold ${styles[band]}`}
    >
      {RISK_BAND_LABEL[band]}
      {score > 0 && <span className="font-mono text-sm">{score}</span>}
    </span>
  );
}

/* ---------------------------------------------------------------- *
 * States: loading, empty, error
 * ---------------------------------------------------------------- */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div
        aria-hidden
        className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-surface-muted text-ink-faint"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.2-3.2" strokeLinecap="round" />
        </svg>
      </div>
      <p className="font-medium text-ink">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Shown whenever a page cannot reach CognoDB. Deliberately explains what to
 * check rather than printing a driver stack trace at a non-technical user.
 */
export function ErrorState({
  title = "Cannot reach the graph database",
  message,
}: {
  title?: string;
  message?: string;
}) {
  return (
    <Card className="border-critical/30">
      <div className="flex flex-col items-center px-6 py-12 text-center">
        <div
          aria-hidden
          className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-critical-soft text-critical"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M12 8v5" strokeLinecap="round" />
            <circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none" />
            <path d="M10.3 3.9 2.6 17.4A2 2 0 0 0 4.3 20.4h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          </svg>
        </div>
        <p className="font-medium text-ink">{title}</p>
        <p className="mt-1 max-w-md text-sm text-ink-muted">
          {message ??
            "The CognoDB instance did not respond. Check that it is running and that COGNODB_URI, COGNODB_USER and COGNODB_PASSWORD are set correctly."}
        </p>
        <Link
          href="/"
          className="mt-5 rounded-lg border border-border px-4 py-2 text-sm font-medium text-ink hover:bg-surface-muted"
        >
          Back to dashboard
        </Link>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- *
 * Dependency chain trail: app > pkg > pkg > vulnerable pkg
 * ---------------------------------------------------------------- */

export function ChainTrail({
  origin,
  chain,
}: {
  origin: string;
  chain: string[];
}) {
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5 font-mono text-xs">
      <li className="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent">
        {origin}
      </li>
      {chain.map((name, index) => {
        const isLast = index === chain.length - 1;
        return (
          <li key={`${name}-${index}`} className="flex items-center gap-1">
            <span aria-hidden className="text-ink-faint">
              →
            </span>
            <Link
              href={`/packages/${encodeURIComponent(name)}`}
              className={`rounded px-1.5 py-0.5 hover:underline ${
                isLast
                  ? "bg-critical-soft font-medium text-critical"
                  : "bg-surface-muted text-ink-muted"
              }`}
            >
              {name}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------------------------------------------------------- *
 * Misc
 * ---------------------------------------------------------------- */

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">
        {label}
      </p>
      <p className="mt-1 font-mono text-xl font-semibold text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

export function formatDownloads(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(0)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return String(value);
}
