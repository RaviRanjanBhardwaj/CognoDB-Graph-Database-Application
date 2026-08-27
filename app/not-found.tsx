import Link from "next/link";
import { Card } from "@/components/ui";

export default function NotFound() {
  return (
    <Card>
      <div className="flex flex-col items-center px-6 py-16 text-center">
        <p className="font-mono text-sm text-ink-faint">404</p>
        <h1 className="mt-2 text-xl font-semibold text-ink">
          Not in the graph
        </h1>
        <p className="mt-2 max-w-sm text-sm text-ink-muted">
          No package, application or advisory matches that name. It may have
          been removed from the dataset, or the link may be misspelled.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
        >
          Back to dashboard
        </Link>
      </div>
    </Card>
  );
}
