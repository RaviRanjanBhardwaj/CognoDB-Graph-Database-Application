import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getApplicationRisk,
  getApplications,
  getExposurePaths,
  getSharedUpstream,
} from "@/lib/queries";
import { load } from "@/lib/load";
import {
  Card,
  CardHeader,
  ChainTrail,
  Chip,
  EmptyState,
  ErrorState,
  PageHeading,
  RiskBadge,
  SeverityBadge,
  Stat,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ApplicationPage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ compare?: string }>;
}) {
  const { name: rawName } = await params;
  const { compare } = await searchParams;
  const name = decodeURIComponent(rawName);

  const loaded = await load(() =>
    Promise.all([
      getApplications(),
      getApplicationRisk(),
      getExposurePaths(name),
    ]),
  );
  if (!loaded.ok) return <ErrorState message={loaded.message} />;
  const [allApps, risks, paths] = loaded.data;

  const app = risks.find((a) => a.name === name);
  if (!app) notFound();

  const others = allApps.filter((a) => a.name !== name);
  const compareWith =
    compare && others.some((a) => a.name === compare) ? compare : null;
  const sharedLoaded = await load(() =>
    compareWith
      ? getSharedUpstream(name, compareWith, { minDepth: 1, limit: 20 })
      : Promise.resolve([]),
  );
  if (!sharedLoaded.ok) return <ErrorState message={sharedLoaded.message} />;
  const shared = sharedLoaded.data;

  const direct = paths.filter((p) => p.hops === 0);
  const transitive = paths.filter((p) => p.hops > 0);

  return (
    <>
      <PageHeading
        eyebrow={app.team}
        title={app.name}
        description={app.description}
        meta={
          <>
            <RiskBadge score={app.riskScore} />
            <Chip>{app.environment}</Chip>
            <Chip tone="accent">
              {app.directDependencies} direct dependencies
            </Chip>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Packages reached"
          value={app.transitiveDependencies}
          hint="within four hops"
        />
        <Stat label="Vulnerable packages" value={app.vulnerablePackages} />
        <Stat
          label="Advisories"
          value={
            app.criticalCount + app.highCount + app.moderateCount + app.lowCount
          }
          hint={`${app.criticalCount} critical, ${app.highCount} high`}
        />
        <Stat
          label="Deepest chain"
          value={paths.length ? Math.max(...paths.map((p) => p.hops)) + 1 : 0}
          hint="hops to a vulnerable package"
        />
      </div>

      <Card className="mb-6">
        <CardHeader
          title="Exposure chains"
          description="Every advisory this application can reach, with the shortest dependency path that gets there. Highlighted package at the end of each chain is the vulnerable one."
        />
        {paths.length === 0 ? (
          <EmptyState
            title="No known exposure"
            description="No advisory in the graph is reachable from this application's dependencies."
          />
        ) : (
          <div className="divide-y divide-border">
            {transitive.length > 0 && (
              <div className="px-5 py-4">
                <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">
                  Transitive — inherited through another package
                </p>
                <ul className="space-y-3.5">
                  {transitive.map((path) => (
                    <li
                      key={`${path.vulnerabilityId}-${path.vulnerablePackage}`}
                    >
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <Link
                          href={`/vulnerabilities/${encodeURIComponent(path.vulnerabilityId)}`}
                          className="font-mono text-sm text-accent hover:underline"
                        >
                          {path.vulnerabilityId}
                        </Link>
                        <SeverityBadge
                          severity={path.severity}
                          cvss={path.cvss}
                        />
                        <span className="text-xs text-ink-muted">
                          {path.hops + 1} hop{path.hops === 0 ? "" : "s"}
                        </span>
                      </div>
                      <p className="mb-1.5 text-sm text-ink-muted">
                        {path.title}
                      </p>
                      <ChainTrail origin={app.name} chain={path.chain} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {direct.length > 0 && (
              <div className="px-5 py-4">
                <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">
                  Direct — declared by this application
                </p>
                <ul className="space-y-3.5">
                  {direct.map((path) => (
                    <li
                      key={`${path.vulnerabilityId}-${path.vulnerablePackage}`}
                    >
                      <div className="mb-1.5 flex flex-wrap items-center gap-2">
                        <Link
                          href={`/vulnerabilities/${encodeURIComponent(path.vulnerabilityId)}`}
                          className="font-mono text-sm text-accent hover:underline"
                        >
                          {path.vulnerabilityId}
                        </Link>
                        <SeverityBadge
                          severity={path.severity}
                          cvss={path.cvss}
                        />
                      </div>
                      <p className="mb-1.5 text-sm text-ink-muted">
                        {path.title}
                      </p>
                      <ChainTrail origin={app.name} chain={path.chain} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Shared upstream"
          description="Packages this application and another both depend on transitively — the hidden coupling that a package.json comparison would miss entirely."
          action={
            <div className="flex flex-wrap gap-1.5">
              {others.map((other) => (
                <Link
                  key={other.name}
                  href={`/applications/${encodeURIComponent(name)}?compare=${encodeURIComponent(other.name)}`}
                  scroll={false}
                  className={`rounded-md px-2 py-1 font-mono text-xs ${
                    other.name === compareWith
                      ? "bg-accent text-white"
                      : "border border-border text-ink-muted hover:bg-surface-muted"
                  }`}
                >
                  {other.name}
                </Link>
              ))}
            </div>
          }
        />
        {!compareWith ? (
          <EmptyState
            title="Pick an application to compare"
            description="Choose one above to find the packages both reach without either declaring it."
          />
        ) : shared.length === 0 ? (
          <EmptyState
            title="No shared transitive packages"
            description={`${name} and ${compareWith} do not reach any common package indirectly.`}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs tracking-wide text-ink-faint uppercase">
                  <th className="px-5 py-2.5 font-medium">Package</th>
                  <th className="px-5 py-2.5 font-medium">From {name}</th>
                  <th className="px-5 py-2.5 font-medium">
                    From {compareWith}
                  </th>
                  <th className="px-5 py-2.5 font-medium">Advisories</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shared.map((row) => (
                  <tr key={row.packageName}>
                    <td className="px-5 py-2.5">
                      <Link
                        href={`/packages/${encodeURIComponent(row.packageName)}`}
                        className="font-mono text-ink hover:underline"
                      >
                        {row.packageName}
                      </Link>
                      {row.deprecated && (
                        <Chip tone="warn">
                          <span className="ml-1">deprecated</span>
                        </Chip>
                      )}
                    </td>
                    <td className="px-5 py-2.5 font-mono text-ink-muted">
                      {row.depthFromFirst + 1} hops
                    </td>
                    <td className="px-5 py-2.5 font-mono text-ink-muted">
                      {row.depthFromSecond + 1} hops
                    </td>
                    <td className="px-5 py-2.5">
                      {row.vulnerabilities.length === 0 ? (
                        <span className="text-xs text-ink-faint">none</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.vulnerabilities.map((id) => (
                            <Link
                              key={id}
                              href={`/vulnerabilities/${encodeURIComponent(id)}`}
                              className="rounded bg-critical-soft px-1.5 py-0.5 font-mono text-xs text-critical hover:underline"
                            >
                              {id}
                            </Link>
                          ))}
                        </div>
                      )}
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
