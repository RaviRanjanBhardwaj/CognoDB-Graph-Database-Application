import Link from "next/link";
import { notFound } from "next/navigation";
import { getDependencyTree, getPackageDetail } from "@/lib/queries";
import { load } from "@/lib/load";
import { DepthControl, GraphView } from "@/components/GraphView";
import {
  Card,
  CardHeader,
  Chip,
  EmptyState,
  ErrorState,
  PageHeading,
  SeverityBadge,
  Stat,
  formatDownloads,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function PackagePage({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ depth?: string }>;
}) {
  const { name: rawName } = await params;
  const { depth: rawDepth } = await searchParams;
  const name = decodeURIComponent(rawName);
  const depth = Math.min(Math.max(Number(rawDepth) || 2, 1), 4);

  const loaded = await load(async () => {
    const packageDetail = await getPackageDetail(name);
    if (!packageDetail) return null;
    const tree = await getDependencyTree(name, depth);
    return { packageDetail, tree };
  });
  if (!loaded.ok) return <ErrorState message={loaded.message} />;
  if (!loaded.data) notFound();
  const { packageDetail: detail, tree } = loaded.data;
  const pkg = detail.package;

  return (
    <>
      <PageHeading
        eyebrow="Package"
        title={pkg.name}
        description={pkg.description}
        meta={
          <>
            <Chip tone="accent">v{pkg.version}</Chip>
            <Chip>{pkg.license}</Chip>
            <Chip>{formatDownloads(pkg.weeklyDownloads)} weekly downloads</Chip>
            {pkg.deprecated && <Chip tone="warn">deprecated</Chip>}
            {detail.vulnerabilities.length > 0 && (
              <Chip tone="warn">
                {detail.vulnerabilities.length} advisor
                {detail.vulnerabilities.length === 1 ? "y" : "ies"}
              </Chip>
            )}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Direct dependencies"
          value={detail.directDependencies.length}
        />
        <Stat
          label="Direct dependents"
          value={detail.directDependents.length}
        />
        <Stat
          label={`Reached at depth ≤ ${depth}`}
          value={tree.nodes.length}
          hint="packages in the subtree"
        />
        <Stat label="Maintainers" value={detail.maintainers.length} />
      </div>

      {detail.vulnerabilities.length > 0 && (
        <Card className="mb-6">
          <CardHeader
            title="Advisories affecting this package"
            description="Anything depending on this package inherits these."
          />
          <ul className="divide-y divide-border">
            {detail.vulnerabilities.map((vuln) => (
              <li key={vuln.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/vulnerabilities/${encodeURIComponent(vuln.id)}`}
                    className="font-mono text-sm text-accent hover:underline"
                  >
                    {vuln.id}
                  </Link>
                  <SeverityBadge severity={vuln.severity} cvss={vuln.cvss} />
                  <span className="text-xs text-ink-muted">
                    {vuln.vulnerableRange} · fixed in {vuln.fixedIn ?? "no fix"}
                  </span>
                </div>
                <p className="mt-1 text-sm text-ink-muted">{vuln.title}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="mb-6">
        <CardHeader
          title="Dependency tree"
          description="Packages reachable from here, arranged by hop distance. Red nodes carry a known advisory."
          action={
            <DepthControl
              basePath={`/packages/${encodeURIComponent(name)}`}
              current={depth}
            />
          }
        />
        <GraphView
          root={pkg.name}
          nodes={tree.nodes}
          edges={tree.edges.map((edge) => ({ from: edge.from, to: edge.to }))}
          emptyMessage="This package has no dependencies — it is a leaf in the graph."
        />
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Depended on by" />
          {detail.directDependents.length === 0 ? (
            <EmptyState title="Nothing depends on this package" />
          ) : (
            <ul className="max-h-80 divide-y divide-border overflow-y-auto">
              {detail.directDependents.map((dep) => (
                <li key={dep.name}>
                  <Link
                    href={`/packages/${encodeURIComponent(dep.name)}`}
                    className="block px-5 py-2.5 font-mono text-sm text-ink hover:bg-surface-muted"
                  >
                    {dep.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Maintainers" />
          {detail.maintainers.length === 0 ? (
            <EmptyState title="No maintainer recorded" />
          ) : (
            <ul className="divide-y divide-border">
              {detail.maintainers.map((maintainer) => (
                <li key={maintainer.username} className="px-5 py-3">
                  <p className="text-sm font-medium text-ink">
                    {maintainer.displayName}
                  </p>
                  <p className="font-mono text-xs text-ink-faint">
                    {maintainer.username} · maintains {maintainer.packageCount}{" "}
                    package{maintainer.packageCount === 1 ? "" : "s"}
                  </p>
                  {detail.maintainers.length === 1 && (
                    <p className="mt-1.5 text-xs text-high">
                      Sole maintainer — a bus-factor risk for everything
                      downstream.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Used directly by applications" />
          {detail.usedByApplications.length === 0 ? (
            <EmptyState
              title="Not a direct dependency"
              description="No application declares this package; it is only reached transitively."
            />
          ) : (
            <ul className="divide-y divide-border">
              {detail.usedByApplications.map((app) => (
                <li key={app.name}>
                  <Link
                    href={`/applications/${encodeURIComponent(app.name)}`}
                    className="block px-5 py-2.5 hover:bg-surface-muted"
                  >
                    <span className="font-mono text-sm text-ink">
                      {app.name}
                    </span>
                    <span className="ml-2 text-xs text-ink-faint">
                      {app.team}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
