"use client";

import { useEffect } from "react";

/**
 * Last-resort boundary. Pages already catch database errors and render a
 * friendly state; this catches anything unexpected so a visitor never sees a
 * blank screen or a raw stack trace.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="rounded-xl border border-border bg-surface px-6 py-16 text-center">
      <h1 className="text-xl font-semibold text-ink">Something went wrong</h1>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-muted">
        The page could not be rendered. If this keeps happening, check that the
        CognoDB instance is reachable and that the dataset has been seeded.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
      >
        Try again
      </button>
    </div>
  );
}
