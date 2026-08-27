import Link from "next/link";
import {
  getApplicationRisk,
  getChokePoints,
  getGraphStats,
  getVulnerabilities,
} from "@/lib/queries";
import { load } from "@/lib/load";
import {
  Card,
  CardHeader,
  Chip,
  EmptyState,
  ErrorState,
  RiskBadge,
  SeverityBadge,
  Stat,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const loaded = await load(() =>
    Promise.all([
      getGraphStats(),
      getApplicationRisk(),
      getVulnerabilities(),
      getChokePoints(6),
    ]),
  );
  if (!loaded.ok) return <ErrorState message={loaded.message} />;
  const [stats, applications, vulnerabilities, chokePoints] = loaded.data;

  const exposed = applications.filter((a) => a.riskScore > 0).length;
  const topVulnerabilities = vulnerabilities
    .filter((v) => v.affectedApplications > 0)
    .slice(0, 6);

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Supply chain posture
        </h1>
        <p className="mt-2 max-w-2xl text-ink-muted">
          Eight applications, {stats.packages} packages and {stats.dependencies}{" "}
          dependency edges. Every number below comes from walking the graph, not
          from a table of direct dependencies.
        </p>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Applications exposed"
          value={`${exposed}/${applications.length}`}
          hint="reach at least one advisory"
        />
        <Stat
          label="Open advisories"
          value={stats.vulnerabilities}
          hint={`${vulnerabilities.filter((v) => v.affectedApplications > 0).length} reach the portfolio`}
        />
        <Stat
          label="Packages tracked"
          value={stats.packages}
          hint={`${stats.dependencies} dependency edges`}
        />
        <Stat
          label="Maintainers"
          value={stats.maintainers}
          hint="ownership across the graph"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Applications by risk"
            description="Severity-weighted rollup of every advisory reachable within four dependency hops."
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
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-surface-muted"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-medium text-ink">
                        {app.name}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {app.team} · {app.transitiveDependencies} packages
                        reached · {app.vulnerablePackages} vulnerable
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {app.criticalCount > 0 && (
                        <Chip tone="warn">{app.criticalCount} critical</Chip>
                      )}
                      {app.highCount > 0 && <Chip>{app.highCount} high</Chip>}
                      {app.environment !== "production" && (
                        <Chip>{app.environment}</Chip>
                      )}
                    </div>
                    <RiskBadge score={app.riskScore} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Widest blast radius"
            description="Advisories ranked by how many applications they actually reach."
          />
          {topVulnerabilities.length === 0 ? (
            <EmptyState
              title="Nothing reaches the portfolio"
              description="No advisory in the graph is reachable from any application."
            />
          ) : (
            <ul className="divide-y divide-border">
              {topVulnerabilities.map((vuln) => (
                <li key={vuln.id}>
                  <Link
                    href={`/vulnerabilities/${encodeURIComponent(vuln.id)}`}
                    className="block px-5 py-3.5 hover:bg-surface-muted"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-sm text-ink">
                        {vuln.id}
                      </span>
                      <SeverityBadge severity={vuln.severity} />
                    </div>
                    <p className="mt-1 truncate text-xs text-ink-muted">
                      {vuln.packageName} · {vuln.affectedApplications} app
                      {vuln.affectedApplications === 1 ? "" : "s"} ·{" "}
                      {vuln.downstreamPackages} packages downstream
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Bus-factor choke points"
          description="Maintainers who are the sole owner of a package that much of the portfolio sits downstream of. A single-maintainer package deep in the graph is a supply chain risk even when no advisory exists today."
        />
        {chokePoints.length === 0 ? (
          <EmptyState title="No single-maintainer packages found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs tracking-wide text-ink-faint uppercase">
                  <th className="px-5 py-2.5 font-medium">Maintainer</th>
                  <th className="px-5 py-2.5 font-medium">Sole-owned</th>
                  <th className="px-5 py-2.5 font-medium">Downstream</th>
                  <th className="px-5 py-2.5 font-medium">Applications</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {chokePoints.map((point) => (
                  <tr key={point.username}>
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink">
                        {point.displayName}
                      </p>
                      <p className="font-mono text-xs text-ink-faint">
                        {point.username}
                      </p>
                    </td>
                    <td className="px-5 py-3 text-ink-muted">
                      <span className="font-mono">
                        {point.soloPackages.length}
                      </span>
                      <span className="ml-2 text-xs text-ink-faint">
                        {point.soloPackages.slice(0, 2).join(", ")}
                        {point.soloPackages.length > 2 ? "…" : ""}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono text-ink">
                      {point.downstreamPackages}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {point.affectedApplications.length === 0 ? (
                          <span className="text-xs text-ink-faint">none</span>
                        ) : (
                          point.affectedApplications.map((app) => (
                            <Chip key={app} tone="accent">
                              {app}
                            </Chip>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
