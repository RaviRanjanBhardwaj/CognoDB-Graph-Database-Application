"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SearchHit } from "@/lib/types";

const HREF: Record<SearchHit["kind"], (id: string) => string> = {
  package: (id) => `/packages/${encodeURIComponent(id)}`,
  application: (id) => `/applications/${encodeURIComponent(id)}`,
  vulnerability: (id) => `/vulnerabilities/${encodeURIComponent(id)}`,
};

const KIND_LABEL: Record<SearchHit["kind"], string> = {
  package: "Package",
  application: "App",
  vulnerability: "CVE",
};

export function SearchBar() {
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = term.trim();
    // Below the threshold there is nothing to fetch. `visibleHits` derives the
    // empty list at render time, so no state has to be reset here.
    if (query.length < 2) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(
          `/api/search?q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as { hits: SearchHit[] };
        setHits(data.hits);
        setFailed(false);
        setHighlight(0);
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setHits([]);
          setFailed(true);
        }
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [term]);

  useEffect(() => {
    function onClickOutside(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function go(hit: SearchHit) {
    setOpen(false);
    setTerm("");
    router.push(HREF[hit.kind](hit.id));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") return setOpen(false);
    if (!hits.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((h) => (h + 1) % hits.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((h) => (h - 1 + hits.length) % hits.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(hits[highlight]);
    }
  }

  const showPanel = open && term.trim().length >= 2;
  const visibleHits = showPanel ? hits : [];

  return (
    <div ref={containerRef} className="relative w-full max-w-md">
      <label htmlFor="site-search" className="sr-only">
        Search packages, applications and advisories
      </label>
      <input
        id="site-search"
        type="search"
        value={term}
        placeholder="Search packages, apps, CVEs…"
        autoComplete="off"
        onChange={(event) => {
          setTerm(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint"
      />

      {showPanel && (
        <div className="absolute top-full right-0 left-0 z-20 mt-1.5 overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
          {loading && !visibleHits.length && (
            <p className="px-3 py-3 text-sm text-ink-muted">Searching…</p>
          )}
          {failed && (
            <p className="px-3 py-3 text-sm text-critical">
              Search is unavailable — the database may be unreachable.
            </p>
          )}
          {!loading && !failed && !visibleHits.length && (
            <p className="px-3 py-3 text-sm text-ink-muted">
              No matches for “{term.trim()}”.
            </p>
          )}
          <ul>
            {visibleHits.map((hit, index) => (
              <li key={`${hit.kind}-${hit.id}`}>
                <button
                  type="button"
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => go(hit)}
                  className={`flex w-full items-baseline gap-2 px-3 py-2 text-left ${
                    index === highlight ? "bg-surface-muted" : ""
                  }`}
                >
                  <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-accent uppercase">
                    {KIND_LABEL[hit.kind]}
                  </span>
                  <span className="truncate font-mono text-sm text-ink">
                    {hit.label}
                  </span>
                  <span className="ml-auto truncate text-xs text-ink-faint">
                    {hit.sublabel}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
