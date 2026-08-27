import Link from "next/link";
import { getApplicationRisk } from "@/lib/queries";
import { load } from "@/lib/load";
import {
  Card,
  CardHeader,
  Chip,
  EmptyState,
  ErrorState,
  RiskBadge,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ApplicationsPage() {
  const loaded = await load(() => getApplicationRisk());
  if (!loaded.ok) return <ErrorState message={loaded.message} />;
  const applications = loaded.data;

  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Applications
        </h1>
        <p className="mt-2 max-w-2xl text-ink-muted">
          Every application in the portfolio, with the exposure inherited
          through its dependency graph.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Portfolio"
          description="Ordered by severity-weighted risk score."
        />
        {applications.length === 0 ? (
          <EmptyState
            title="No applications in the graph"
            description="Run npm run seed to load the dataset."
          />
        ) : (
          <ul className="divide-y divide-border">
            {applications.map((app) => (
              <li key={app.name}>
                <Link
                  href={`/applications/${encodeURIComponent(app.name)}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 hover:bg-surface-muted"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-sm font-medium text-ink">
                      {app.name}
                    </p>
                    <p className="mt-0.5 text-sm text-ink-muted">
                      {app.description}
                    </p>
                    <p className="mt-1 text-xs text-ink-faint">
                      {app.team} · {app.directDependencies} direct ·{" "}
                      {app.transitiveDependencies} reached ·{" "}
                      {app.vulnerablePackages} vulnerable
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {app.criticalCount > 0 && (
                      <Chip tone="warn">{app.criticalCount} critical</Chip>
                    )}
                    {app.highCount > 0 && <Chip>{app.highCount} high</Chip>}
                    <Chip>{app.environment}</Chip>
                  </div>
                  <RiskBadge score={app.riskScore} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
