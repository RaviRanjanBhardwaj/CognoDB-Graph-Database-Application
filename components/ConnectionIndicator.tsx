"use client";

import { useEffect, useState } from "react";

type Status = "checking" | "up" | "down";

/**
 * Small live indicator in the header. Polls /api/health so a database outage is
 * visible immediately rather than only when a page fails to load.
 */
export function ConnectionIndicator() {
  const [status, setStatus] = useState<Status>("checking");
  const [detail, setDetail] = useState("Checking connection…");

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        const data = (await response.json()) as {
          status: string;
          message?: string;
        };
        if (cancelled) return;
        if (response.ok && data.status === "up") {
          setStatus("up");
          setDetail("Connected to CognoDB");
        } else {
          setStatus("down");
          setDetail(data.message ?? "Database unreachable");
        }
      } catch {
        if (!cancelled) {
          setStatus("down");
          setDetail("Database unreachable");
        }
      }
    }

    poll();
    const timer = setInterval(poll, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const colour =
    status === "up"
      ? "var(--color-safe)"
      : status === "down"
        ? "var(--color-critical)"
        : "var(--color-ink-faint)";

  return (
    <span
      title={detail}
      className="hidden items-center gap-1.5 text-xs text-ink-muted sm:inline-flex"
    >
      <span
        aria-hidden
        style={{ backgroundColor: colour }}
        className="inline-block h-2 w-2 shrink-0 rounded-full"
      />
      <span className="sr-only">Database status: </span>
      {status === "up" ? "Live" : status === "down" ? "Offline" : "…"}
    </span>
  );
}
