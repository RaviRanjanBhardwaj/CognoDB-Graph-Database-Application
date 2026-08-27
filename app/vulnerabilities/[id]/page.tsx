import Link from "next/link";
import { notFound } from "next/navigation";
import { getBlastRadius, getPackageDetail } from "@/lib/queries";
import { load } from "@/lib/load";
import { GraphView } from "@/components/GraphView";
import {
  Card,
  CardHeader,
  ChainTrail,
  Chip,
  EmptyState,
  ErrorState,
  PageHeading,
  SeverityBadge,
  Stat,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function VulnerabilityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = decodeURIComponent(rawId);

  const loaded = await load(async () => {
    const blast = await getBlastRadius(id);
    if (!blast) return null;
    const packageDetail = await getPackageDetail(
      blast.vulnerability.packageName,
    );
    return { blast, packageDetail };
  });
  if (!loaded.ok) return <ErrorState message={loaded.message} />;
  if (!loaded.data) notFound();
  const { blast, packageDetail: detail } = loaded.data;
  const { vulnerability, dependents, applications } = blast;
  const advisory = detail?.vulnerabilities.find((v) => v.id === id);

  // The blast radius drawn as a layered graph: the vulnerable package on the
  // left, everything that inherits the problem fanning out to the right.
  const graphNodes = dependents.map((d) => ({
    name: d.name,
    depth: d.hops,
    severity: null,
  }));
  const graphEdges = dependents.map((d) => ({
    from: vulnerability.packageName,
    to: d.name,
  }));

  return (
    <>
      <PageHeading
        eyebrow="Advisory"
        title={vulnerability.id}
        description={vulnerability.summary}
        meta={
          <>
            <SeverityBadge
              severity={vulnerability.severity}
              cvss={vulnerability.cvss}
            />
            <Chip>Published {vulnerability.publishedAt}</Chip>
            <Chip tone="accent">
              affects{" "}
              <Link
                href={`/packages/${encodeURIComponent(vulnerability.packageName)}`}
                className="underline"
              >
                {vulnerability.packageName}
              </Link>
            </Chip>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Applications reached"
          value={applications.length}
          hint={applications.length ? "act on these" : "portfolio unaffected"}
        />
        <Stat
          label="Packages downstream"
          value={dependents.length}
          hint="inherit the vulnerable code"
        />
        <Stat
          label="Vulnerable version"
          value={
            <span className="text-base">
              {advisory?.vulnerableRange || vulnerability.packageName}
            </span>
          }
        />
        <Stat
          label="Fixed in"
          value={
            <span className="text-base">{advisory?.fixedIn ?? "no fix"}</span>
          }
          hint={advisory?.fixedIn ? "upgrade target" : "package is deprecated"}
        />
      </div>

      <Card className="mb-6">
        <CardHeader
          title="Impacted applications"
          description="Reached by walking inbound dependency edges from the vulnerable package. The chain shows exactly why each application is affected."
        />
        {applications.length === 0 ? (
          <EmptyState
            title="No application reaches this package"
            description="This advisory exists in the graph but nothing in the portfolio depends on the affected package."
          />
        ) : (
          <ul className="divide-y divide-border">
            {applications.map((app) => (
              <li key={app.name} className="px-5 py-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Link
                    href={`/applications/${encodeURIComponent(app.name)}`}
                    className="font-mono text-sm font-medium text-accent hover:underline"
                  >
                    {app.name}
                  </Link>
                  <Chip>{app.team}</Chip>
                  <span className="text-xs text-ink-muted">
                    {app.hops + 1} hop{app.hops === 0 ? "" : "s"} away
                  </span>
                </div>
                <ChainTrail origin={app.name} chain={app.chain} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Blast radius"
          description={`Every package that transitively depends on ${vulnerability.packageName}, arranged by distance.`}
        />
        {dependents.length === 0 ? (
          <EmptyState
            title="Nothing depends on this package"
            description="The vulnerable package is a leaf in this graph."
          />
        ) : (
          <GraphView
            root={vulnerability.packageName}
            nodes={graphNodes}
            edges={graphEdges}
          />
        )}
      </Card>
    </>
  );
}
