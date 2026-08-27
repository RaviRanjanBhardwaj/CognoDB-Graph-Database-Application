import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SearchBar } from "@/components/SearchBar";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import "./globals.css";

export const metadata: Metadata = {
  title: "DepGraph — supply chain risk explorer",
  description:
    "Trace which applications a vulnerability actually reaches, and through which dependency chain.",
};

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/applications", label: "Applications" },
  { href: "/vulnerabilities", label: "Advisories" },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="sticky top-0 z-30 border-b border-border bg-surface/85 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="1.7"
                aria-hidden
              >
                <circle cx="5" cy="12" r="2.4" />
                <circle cx="19" cy="5.5" r="2.4" />
                <circle cx="19" cy="18.5" r="2.4" />
                <path
                  d="M7.2 10.9 16.8 6.6M7.2 13.1l9.6 4.3"
                  strokeLinecap="round"
                />
              </svg>
              <span className="font-mono text-base font-semibold tracking-tight text-ink">
                depgraph
              </span>
            </Link>

            <nav className="order-3 flex gap-1 sm:order-none">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-md px-2.5 py-1.5 text-sm text-ink-muted hover:bg-surface-muted hover:text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            <div className="ml-auto flex items-center gap-3">
              <SearchBar />
              <ConnectionIndicator />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>

        <footer className="mx-auto max-w-7xl px-4 pt-4 pb-10 text-xs text-ink-faint sm:px-6">
          Graph data served from CognoDB over Bolt. Dataset is a curated
          illustrative snapshot of the npm ecosystem, not a live security feed.
        </footer>
      </body>
    </html>
  );
}
