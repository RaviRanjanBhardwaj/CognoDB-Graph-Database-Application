import Link from "next/link";
import { getVulnerabilities } from "@/lib/queries";
import { load } from "@/lib/load";
import {
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  SeverityBadge,
} from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function VulnerabilitiesPage() {
  const loaded = await load(() => getVulnerabilities());
  if (!loaded.ok) return <ErrorState message={loaded.message} />;
  const vulnerabilities = loaded.data;
  const reaching = vulnerabilities.filter((v) => v.affectedApplications > 0);
  const contained = vulnerabilities.filter((v) => v.affectedApplications === 0);

  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Advisories
        </h1>
        <p className="mt-2 max-w-2xl text-ink-muted">
          Ranked by how far each one actually spreads — the number of
          applications it reaches, not its CVSS score alone.
        </p>
      </div>

      <Card className="mb-6">
        <CardHeader
          title={`Reaching the portfolio (${reaching.length})`}
          description="At least one application depends on the affected package, directly or transitively."
        />
        {reaching.length === 0 ? (
          <EmptyState title="Nothing currently reaches the portfolio" />
        ) : (
          <VulnTable rows={reaching} />
        )}
      </Card>

      <Card>
        <CardHeader
          title={`Not reachable (${contained.length})`}
          description="Present in the graph, but no application depends on the affected package."
        />
        {contained.length === 0 ? (
          <EmptyState title="Every advisory reaches at least one application" />
        ) : (
          <VulnTable rows={contained} />
        )}
      </Card>
    </>
  );
}

function VulnTable({
  rows,
}: {
  rows: Awaited<ReturnType<typeof getVulnerabilities>>;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs tracking-wide text-ink-faint uppercase">
            <th className="px-5 py-2.5 font-medium">Advisory</th>
            <th className="px-5 py-2.5 font-medium">Package</th>
            <th className="px-5 py-2.5 font-medium">Severity</th>
            <th className="px-5 py-2.5 font-medium">Apps</th>
            <th className="px-5 py-2.5 font-medium">Downstream</th>
            <th className="px-5 py-2.5 font-medium">Fixed in</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((vuln) => (
            <tr key={vuln.id} className="hover:bg-surface-muted">
              <td className="px-5 py-3">
                <Link
                  href={`/vulnerabilities/${encodeURIComponent(vuln.id)}`}
                  className="font-mono text-accent hover:underline"
                >
                  {vuln.id}
                </Link>
                <p className="mt-0.5 max-w-sm truncate text-xs text-ink-muted">
                  {vuln.title}
                </p>
              </td>
              <td className="px-5 py-3">
                <Link
                  href={`/packages/${encodeURIComponent(vuln.packageName)}`}
                  className="font-mono text-xs text-ink hover:underline"
                >
                  {vuln.packageName}
                </Link>
              </td>
              <td className="px-5 py-3">
                <SeverityBadge severity={vuln.severity} cvss={vuln.cvss} />
              </td>
              <td className="px-5 py-3 font-mono text-ink">
                {vuln.affectedApplications}
              </td>
              <td className="px-5 py-3 font-mono text-ink-muted">
                {vuln.downstreamPackages}
              </td>
              <td className="px-5 py-3 font-mono text-xs text-ink-muted">
                {vuln.fixedIn ?? "no fix"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
