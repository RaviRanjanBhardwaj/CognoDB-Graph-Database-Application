/**
 * Every Cypher query the application runs.
 *
 * Two rules hold throughout this file:
 *   1. Values reach the database as parameters (`$name`), never by string
 *      concatenation.
 *   2. Only core openCypher is used -- no APOC, no GDS -- so the queries run on
 *      CognoDB exactly as written.
 *
 * One Cypher constraint shapes several queries below: the bounds of a
 * variable-length pattern cannot be parameterised. `[:DEPENDS_ON*1..$depth]` is
 * a syntax error. Where the user controls depth, the pattern therefore carries
 * a fixed upper bound and the query filters with `length(path) <= $maxDepth`.
 */
import { readQuery, toNumber } from "./neo4j";
import { riskScore } from "./risk";
import type {
  ApplicationRisk,
  ApplicationSummary,
  ChokePoint,
  DependencyEdge,
  ExposurePath,
  MaintainerSummary,
  PackageDetail,
  PackageSummary,
  SearchHit,
  Severity,
  SharedUpstream,
  VulnerabilitySummary,
} from "./types";

/** Hard ceiling on traversal depth, matching the literal bounds in the Cypher. */
export const MAX_DEPTH = 5;

function clampDepth(depth: number): number {
  if (!Number.isFinite(depth)) return 3;
  return Math.min(Math.max(Math.trunc(depth), 1), MAX_DEPTH);
}

function asPackage(node: Record<string, unknown>): PackageSummary {
  return {
    name: String(node.name),
    version: String(node.version ?? ""),
    description: String(node.description ?? ""),
    weeklyDownloads: toNumber(node.weeklyDownloads),
    license: String(node.license ?? ""),
    deprecated: Boolean(node.deprecated),
  };
}

/* ------------------------------------------------------------------ *
 * Query 1 — Portfolio risk (dashboard)
 *
 * For every application, walk out through its direct dependencies and up to
 * four further DEPENDS_ON hops, then look for vulnerabilities attached to any
 * package reached. Relational equivalent: a recursive CTE per application plus
 * a pivot, and it still cannot tell you *how* the app reaches the package.
 * ------------------------------------------------------------------ */
export const APPLICATION_RISK_CYPHER = `
MATCH (a:Application)
OPTIONAL MATCH (a)-[:USES]->(direct:Package)
WITH a, count(DISTINCT direct) AS directDependencies
OPTIONAL MATCH (a)-[:USES]->(:Package)-[:DEPENDS_ON*0..4]->(reached:Package)
WITH a, directDependencies, count(DISTINCT reached) AS transitiveDependencies
OPTIONAL MATCH (a)-[:USES]->(:Package)-[:DEPENDS_ON*0..4]->(vp:Package)<-[:AFFECTS]-(v:Vulnerability)
WITH a, directDependencies, transitiveDependencies,
     count(DISTINCT vp) AS vulnerablePackages,
     collect(DISTINCT v) AS findings
RETURN a.name AS name,
       a.team AS team,
       a.environment AS environment,
       a.description AS description,
       directDependencies,
       transitiveDependencies,
       vulnerablePackages,
       size([f IN findings WHERE f.severity = 'CRITICAL']) AS criticalCount,
       size([f IN findings WHERE f.severity = 'HIGH']) AS highCount,
       size([f IN findings WHERE f.severity = 'MODERATE']) AS moderateCount,
       size([f IN findings WHERE f.severity = 'LOW']) AS lowCount
ORDER BY a.name
`;

export async function getApplicationRisk(): Promise<ApplicationRisk[]> {
  const rows = await readQuery(APPLICATION_RISK_CYPHER, {}, (record) => {
    const counts = {
      criticalCount: toNumber(record.get("criticalCount")),
      highCount: toNumber(record.get("highCount")),
      moderateCount: toNumber(record.get("moderateCount")),
      lowCount: toNumber(record.get("lowCount")),
    };
    return {
      name: String(record.get("name")),
      team: String(record.get("team")),
      environment: String(record.get("environment")),
      description: String(record.get("description")),
      directDependencies: toNumber(record.get("directDependencies")),
      transitiveDependencies: toNumber(record.get("transitiveDependencies")),
      vulnerablePackages: toNumber(record.get("vulnerablePackages")),
      ...counts,
      riskScore: riskScore(counts),
    } satisfies ApplicationRisk;
  });
  return rows.sort(
    (a, b) => b.riskScore - a.riskScore || a.name.localeCompare(b.name),
  );
}

/* ------------------------------------------------------------------ *
 * Query 2 — Exposure paths (shortestPath)
 *
 * The query a relational schema cannot answer: not "is this app exposed?" but
 * "through which chain?". `shortestPath` returns a path object; the chain of
 * package names is read straight off it.
 * ------------------------------------------------------------------ */
export const EXPOSURE_PATHS_CYPHER = `
MATCH (a:Application { name: $name })
MATCH (v:Vulnerability)-[:AFFECTS]->(vulnerable:Package)
MATCH path = shortestPath((a)-[:USES|DEPENDS_ON*1..6]->(vulnerable))
WITH v, vulnerable, path
RETURN v.id AS vulnerabilityId,
       v.severity AS severity,
       v.cvss AS cvss,
       v.title AS title,
       vulnerable.name AS vulnerablePackage,
       [n IN nodes(path)[1..] | n.name] AS chain,
       length(path) - 1 AS hops
ORDER BY v.cvss DESC, vulnerable.name
`;

export async function getExposurePaths(name: string): Promise<ExposurePath[]> {
  return readQuery(EXPOSURE_PATHS_CYPHER, { name }, (record) => ({
    vulnerabilityId: String(record.get("vulnerabilityId")),
    severity: String(record.get("severity")) as Severity,
    cvss: toNumber(record.get("cvss")),
    title: String(record.get("title")),
    vulnerablePackage: String(record.get("vulnerablePackage")),
    fixedIn: null,
    chain: (record.get("chain") as string[]) ?? [],
    hops: toNumber(record.get("hops")),
  }));
}

/* ------------------------------------------------------------------ *
 * Query 3 — Bus-factor choke points
 *
 * Packages with exactly one maintainer, ranked by how much of the graph sits
 * downstream of them. Recursion plus aggregation over the recursion, which is
 * where recursive SQL becomes genuinely painful.
 * ------------------------------------------------------------------ */
export const CHOKE_POINTS_CYPHER = `
MATCH (m:Maintainer)-[:MAINTAINS]->(p:Package)
WITH p, collect(m) AS maintainers
WHERE size(maintainers) = 1
WITH maintainers[0] AS maintainer, p
OPTIONAL MATCH (dependent:Package)-[:DEPENDS_ON*1..4]->(p)
WITH maintainer, p, count(DISTINCT dependent) AS downstream
OPTIONAL MATCH (app:Application)-[:USES]->(:Package)-[:DEPENDS_ON*0..4]->(p)
WITH maintainer, p, downstream, collect(DISTINCT app.name) AS appsForPackage
// Group by maintainer alone. Everything else must be aggregated here -- leaving
// a per-package value in scope would split one maintainer across several rows.
WITH maintainer,
     collect(p.name) AS soloPackages,
     sum(downstream) AS downstreamPackages,
     collect(appsForPackage) AS appLists
RETURN maintainer.username AS username,
       maintainer.displayName AS displayName,
       maintainer.githubUrl AS githubUrl,
       soloPackages,
       downstreamPackages,
       reduce(acc = [], list IN appLists |
         acc + [name IN list WHERE NOT name IN acc]) AS affectedApplications
ORDER BY downstreamPackages DESC, username
LIMIT $limit
`;

export async function getChokePoints(limit = 8): Promise<ChokePoint[]> {
  return readQuery(CHOKE_POINTS_CYPHER, { limit }, (record) => ({
    username: String(record.get("username")),
    displayName: String(record.get("displayName")),
    githubUrl: String(record.get("githubUrl")),
    soloPackages: (record.get("soloPackages") as string[]) ?? [],
    downstreamPackages: toNumber(record.get("downstreamPackages")),
    affectedApplications:
      (record.get("affectedApplications") as string[]) ?? [],
  }));
}

/* ------------------------------------------------------------------ *
 * Query 4 — Transitive dependency tree
 *
 * Two passes: first the reachable packages with their minimum depth, then the
 * edges that fall entirely inside that set. Splitting it keeps both queries
 * simple and lets the UI draw a layered graph directly from the result.
 * ------------------------------------------------------------------ */
export const DEPENDENCY_NODES_CYPHER = `
MATCH path = (root:Package { name: $name })-[:DEPENDS_ON*1..5]->(dep:Package)
WHERE length(path) <= $maxDepth
WITH dep, min(length(path)) AS depth
OPTIONAL MATCH (dep)<-[:AFFECTS]-(v:Vulnerability)
RETURN dep.name AS name, depth, collect(v.severity) AS severities
ORDER BY depth, name
`;

export const DEPENDENCY_EDGES_CYPHER = `
MATCH path = (root:Package { name: $name })-[:DEPENDS_ON*1..5]->(dep:Package)
WHERE length(path) <= $maxDepth
WITH collect(DISTINCT dep) AS reached, root
WITH reached + [root] AS scope
UNWIND scope AS source
MATCH (source)-[r:DEPENDS_ON]->(target:Package)
WHERE target IN scope
RETURN DISTINCT source.name AS source, target.name AS target,
       r.scope AS scope, r.range AS range
`;

export interface DependencyTree {
  root: string;
  nodes: { name: string; depth: number; severity: Severity | null }[];
  edges: DependencyEdge[];
}

function worstSeverity(severities: (string | null)[]): Severity | null {
  const order: Severity[] = ["CRITICAL", "HIGH", "MODERATE", "LOW"];
  for (const level of order) {
    if (severities.includes(level)) return level;
  }
  return null;
}

export async function getDependencyTree(
  name: string,
  depth: number,
): Promise<DependencyTree> {
  const maxDepth = clampDepth(depth);

  const nodes = await readQuery(
    DEPENDENCY_NODES_CYPHER,
    { name, maxDepth },
    (record) => ({
      name: String(record.get("name")),
      depth: toNumber(record.get("depth")),
      severity: worstSeverity(
        (record.get("severities") as (string | null)[]) ?? [],
      ),
    }),
  );

  const depthByName = new Map(nodes.map((n) => [n.name, n.depth]));
  const severityByName = new Map(nodes.map((n) => [n.name, n.severity]));

  const edges = await readQuery(
    DEPENDENCY_EDGES_CYPHER,
    { name, maxDepth },
    (record) => {
      const target = String(record.get("target"));
      return {
        from: String(record.get("source")),
        to: target,
        depth: depthByName.get(target) ?? 0,
        scope: (String(record.get("scope")) === "dev" ? "dev" : "prod") as
          "dev" | "prod",
        range: String(record.get("range") ?? ""),
        toVulnerable: Boolean(severityByName.get(target)),
        toSeverity: severityByName.get(target) ?? null,
      } satisfies DependencyEdge;
    },
  );

  return { root: name, nodes, edges };
}

/* ------------------------------------------------------------------ *
 * Query 5 — Shared upstream between two applications
 *
 * The diamond: a package both applications reach, that neither one declares.
 * Expressing this relationally means two recursive CTEs and an intersection.
 * ------------------------------------------------------------------ */
export const SHARED_UPSTREAM_CYPHER = `
MATCH (first:Application { name: $first })
MATCH (second:Application { name: $second })
MATCH (p:Package)
MATCH pathFirst = shortestPath((first)-[:USES|DEPENDS_ON*1..6]->(p))
MATCH pathSecond = shortestPath((second)-[:USES|DEPENDS_ON*1..6]->(p))
WITH p,
     length(pathFirst) - 1 AS depthFromFirst,
     length(pathSecond) - 1 AS depthFromSecond
WHERE depthFromFirst >= $minDepth AND depthFromSecond >= $minDepth
OPTIONAL MATCH (p)<-[:AFFECTS]-(v:Vulnerability)
RETURN p.name AS name,
       p.version AS version,
       p.deprecated AS deprecated,
       depthFromFirst,
       depthFromSecond,
       collect(v.id) AS vulnerabilities
ORDER BY size(collect(v.id)) DESC, depthFromFirst + depthFromSecond DESC, name
LIMIT $limit
`;

export async function getSharedUpstream(
  first: string,
  second: string,
  options: { minDepth?: number; limit?: number } = {},
): Promise<SharedUpstream[]> {
  const minDepth = options.minDepth ?? 1;
  const limit = options.limit ?? 25;
  return readQuery(
    SHARED_UPSTREAM_CYPHER,
    { first, second, minDepth, limit },
    (record) => ({
      packageName: String(record.get("name")),
      version: String(record.get("version") ?? ""),
      deprecated: Boolean(record.get("deprecated")),
      depthFromFirst: toNumber(record.get("depthFromFirst")),
      depthFromSecond: toNumber(record.get("depthFromSecond")),
      directOfEither:
        toNumber(record.get("depthFromFirst")) === 0 ||
        toNumber(record.get("depthFromSecond")) === 0,
      vulnerabilities: (
        (record.get("vulnerabilities") as string[]) ?? []
      ).filter(Boolean),
    }),
  );
}

/* ------------------------------------------------------------------ *
 * Query 6 — Blast radius of one vulnerability
 *
 * Reverse traversal: start at the vulnerable package and walk *inbound*
 * DEPENDS_ON edges to find everything that would inherit the problem.
 * ------------------------------------------------------------------ */
export const BLAST_RADIUS_CYPHER = `
MATCH (v:Vulnerability { id: $id })-[:AFFECTS]->(target:Package)
OPTIONAL MATCH path = (dependent:Package)-[:DEPENDS_ON*1..5]->(target)
WHERE length(path) <= $maxDepth
WITH v, target, dependent, min(length(path)) AS hops
RETURN v.id AS id,
       v.severity AS severity,
       v.cvss AS cvss,
       v.title AS title,
       v.summary AS summary,
       v.publishedAt AS publishedAt,
       target.name AS packageName,
       target.version AS packageVersion,
       collect({ name: dependent.name, hops: hops }) AS dependents
`;

export const BLAST_RADIUS_APPS_CYPHER = `
MATCH (v:Vulnerability { id: $id })-[:AFFECTS]->(target:Package)
MATCH (app:Application)
MATCH path = shortestPath((app)-[:USES|DEPENDS_ON*1..6]->(target))
RETURN app.name AS name,
       app.team AS team,
       app.environment AS environment,
       app.description AS description,
       [n IN nodes(path)[1..] | n.name] AS chain,
       length(path) - 1 AS hops
ORDER BY hops, name
`;

export interface BlastRadius {
  vulnerability: VulnerabilitySummary;
  packageVersion: string;
  dependents: { name: string; hops: number }[];
  applications: (ApplicationSummary & { chain: string[]; hops: number })[];
}

export async function getBlastRadius(
  id: string,
  depth = MAX_DEPTH,
): Promise<BlastRadius | null> {
  const maxDepth = clampDepth(depth);

  const rows = await readQuery(
    BLAST_RADIUS_CYPHER,
    { id, maxDepth },
    (record) => ({
      vulnerability: {
        id: String(record.get("id")),
        severity: String(record.get("severity")) as Severity,
        cvss: toNumber(record.get("cvss")),
        title: String(record.get("title")),
        summary: String(record.get("summary")),
        publishedAt: String(record.get("publishedAt")),
        packageName: String(record.get("packageName")),
        fixedIn: null,
        vulnerableRange: "",
      } satisfies VulnerabilitySummary,
      packageVersion: String(record.get("packageVersion") ?? ""),
      dependents: (
        (record.get("dependents") as {
          name: string | null;
          hops: unknown;
        }[]) ?? []
      )
        .filter((d) => d.name)
        .map((d) => ({ name: String(d.name), hops: toNumber(d.hops) })),
    }),
  );

  if (!rows.length) return null;

  const applications = await readQuery(
    BLAST_RADIUS_APPS_CYPHER,
    { id },
    (record) => ({
      name: String(record.get("name")),
      team: String(record.get("team")),
      environment: String(record.get("environment")),
      description: String(record.get("description")),
      chain: (record.get("chain") as string[]) ?? [],
      hops: toNumber(record.get("hops")),
    }),
  );

  return { ...rows[0], applications };
}

/* ------------------------------------------------------------------ *
 * Supporting queries — detail pages, listings and search
 * ------------------------------------------------------------------ */

export const PACKAGE_DETAIL_CYPHER = `
MATCH (p:Package { name: $name })
OPTIONAL MATCH (m:Maintainer)-[:MAINTAINS]->(p)
OPTIONAL MATCH (m)-[:MAINTAINS]->(owned:Package)
WITH p, m, count(DISTINCT owned) AS ownedCount
WITH p, collect(DISTINCT CASE WHEN m IS NULL THEN NULL ELSE
       { username: m.username, displayName: m.displayName, githubUrl: m.githubUrl, packageCount: ownedCount }
     END) AS maintainers
OPTIONAL MATCH (v:Vulnerability)-[af:AFFECTS]->(p)
WITH p, maintainers, collect(DISTINCT CASE WHEN v IS NULL THEN NULL ELSE
       { id: v.id, severity: v.severity, cvss: v.cvss, title: v.title, summary: v.summary,
         publishedAt: v.publishedAt, fixedIn: af.fixedIn, vulnerableRange: af.vulnerableRange }
     END) AS vulnerabilities
OPTIONAL MATCH (p)-[:DEPENDS_ON]->(dep:Package)
WITH p, maintainers, vulnerabilities, collect(DISTINCT dep) AS dependencies
OPTIONAL MATCH (dependent:Package)-[:DEPENDS_ON]->(p)
WITH p, maintainers, vulnerabilities, dependencies, collect(DISTINCT dependent) AS dependents
OPTIONAL MATCH (app:Application)-[:USES]->(p)
RETURN p AS pkg, maintainers, vulnerabilities, dependencies, dependents,
       collect(DISTINCT app) AS applications
`;

export async function getPackageDetail(
  name: string,
): Promise<PackageDetail | null> {
  const rows = await readQuery(PACKAGE_DETAIL_CYPHER, { name }, (record) => {
    const pkg = (record.get("pkg") as { properties: Record<string, unknown> })
      .properties;
    const clean = <T>(list: (T | null)[]): T[] =>
      list.filter((x): x is T => x != null);

    return {
      package: asPackage(pkg),
      maintainers: clean(
        (record.get("maintainers") as (Record<string, unknown> | null)[]) ?? [],
      ).map((m) => ({
        username: String(m.username),
        displayName: String(m.displayName),
        githubUrl: String(m.githubUrl),
        packageCount: toNumber(m.packageCount),
      })) satisfies MaintainerSummary[],
      vulnerabilities: clean(
        (record.get("vulnerabilities") as (Record<string, unknown> | null)[]) ??
          [],
      ).map((v) => ({
        id: String(v.id),
        severity: String(v.severity) as Severity,
        cvss: toNumber(v.cvss),
        title: String(v.title),
        summary: String(v.summary),
        publishedAt: String(v.publishedAt),
        packageName: name,
        fixedIn: v.fixedIn == null ? null : String(v.fixedIn),
        vulnerableRange: String(v.vulnerableRange ?? ""),
      })) satisfies VulnerabilitySummary[],
      directDependencies: (
        (record.get("dependencies") as {
          properties: Record<string, unknown>;
        }[]) ?? []
      ).map((n) => asPackage(n.properties)),
      directDependents: (
        (record.get("dependents") as {
          properties: Record<string, unknown>;
        }[]) ?? []
      ).map((n) => asPackage(n.properties)),
      usedByApplications: (
        (record.get("applications") as {
          properties: Record<string, unknown>;
        }[]) ?? []
      ).map((n) => ({
        name: String(n.properties.name),
        team: String(n.properties.team),
        environment: String(n.properties.environment),
        description: String(n.properties.description),
      })),
    } satisfies PackageDetail;
  });

  return rows[0] ?? null;
}

export const VULNERABILITY_LIST_CYPHER = `
MATCH (v:Vulnerability)-[af:AFFECTS]->(p:Package)
OPTIONAL MATCH (dependent:Package)-[:DEPENDS_ON*1..4]->(p)
WITH v, af, p, count(DISTINCT dependent) AS reach
OPTIONAL MATCH (app:Application)-[:USES]->(:Package)-[:DEPENDS_ON*0..4]->(p)
RETURN v.id AS id, v.severity AS severity, v.cvss AS cvss, v.title AS title,
       v.summary AS summary, v.publishedAt AS publishedAt,
       p.name AS packageName, af.fixedIn AS fixedIn, af.vulnerableRange AS vulnerableRange,
       reach AS downstreamPackages,
       count(DISTINCT app) AS affectedApplications
ORDER BY count(DISTINCT app) DESC, v.cvss DESC, v.id
`;

export interface VulnerabilityListEntry extends VulnerabilitySummary {
  downstreamPackages: number;
  affectedApplications: number;
}

export async function getVulnerabilities(): Promise<VulnerabilityListEntry[]> {
  return readQuery(VULNERABILITY_LIST_CYPHER, {}, (record) => ({
    id: String(record.get("id")),
    severity: String(record.get("severity")) as Severity,
    cvss: toNumber(record.get("cvss")),
    title: String(record.get("title")),
    summary: String(record.get("summary")),
    publishedAt: String(record.get("publishedAt")),
    packageName: String(record.get("packageName")),
    fixedIn:
      record.get("fixedIn") == null ? null : String(record.get("fixedIn")),
    vulnerableRange: String(record.get("vulnerableRange") ?? ""),
    downstreamPackages: toNumber(record.get("downstreamPackages")),
    affectedApplications: toNumber(record.get("affectedApplications")),
  }));
}

export const APPLICATION_NAMES_CYPHER = `
MATCH (a:Application)
RETURN a.name AS name, a.team AS team, a.environment AS environment,
       a.description AS description
ORDER BY a.name
`;

export async function getApplications(): Promise<ApplicationSummary[]> {
  return readQuery(APPLICATION_NAMES_CYPHER, {}, (record) => ({
    name: String(record.get("name")),
    team: String(record.get("team")),
    environment: String(record.get("environment")),
    description: String(record.get("description")),
  }));
}

export const GRAPH_STATS_CYPHER = `
MATCH (p:Package) WITH count(p) AS packages
MATCH (m:Maintainer) WITH packages, count(m) AS maintainers
MATCH (v:Vulnerability) WITH packages, maintainers, count(v) AS vulnerabilities
MATCH (a:Application) WITH packages, maintainers, vulnerabilities, count(a) AS applications
MATCH ()-[r:DEPENDS_ON]->()
RETURN packages, maintainers, vulnerabilities, applications, count(r) AS dependencies
`;

export interface GraphStats {
  packages: number;
  maintainers: number;
  vulnerabilities: number;
  applications: number;
  dependencies: number;
}

export async function getGraphStats(): Promise<GraphStats> {
  const rows = await readQuery(GRAPH_STATS_CYPHER, {}, (record) => ({
    packages: toNumber(record.get("packages")),
    maintainers: toNumber(record.get("maintainers")),
    vulnerabilities: toNumber(record.get("vulnerabilities")),
    applications: toNumber(record.get("applications")),
    dependencies: toNumber(record.get("dependencies")),
  }));
  return (
    rows[0] ?? {
      packages: 0,
      maintainers: 0,
      vulnerabilities: 0,
      applications: 0,
      dependencies: 0,
    }
  );
}

export const SEARCH_CYPHER = `
CALL {
  MATCH (p:Package)
  WHERE toLower(p.name) CONTAINS $term
  RETURN 'package' AS kind, p.name AS id, p.name AS label,
         p.description AS sublabel, p.weeklyDownloads AS rank
  LIMIT 8
UNION
  MATCH (a:Application)
  WHERE toLower(a.name) CONTAINS $term OR toLower(a.team) CONTAINS $term
  RETURN 'application' AS kind, a.name AS id, a.name AS label,
         a.team AS sublabel, 1000000000 AS rank
  LIMIT 5
UNION
  MATCH (v:Vulnerability)
  WHERE toLower(v.id) CONTAINS $term OR toLower(v.title) CONTAINS $term
  RETURN 'vulnerability' AS kind, v.id AS id, v.id AS label,
         v.title AS sublabel, 900000000 AS rank
  LIMIT 5
}
RETURN kind, id, label, sublabel
ORDER BY rank DESC
LIMIT 15
`;

export async function search(term: string): Promise<SearchHit[]> {
  const normalised = term.trim().toLowerCase();
  if (normalised.length < 2) return [];
  return readQuery(SEARCH_CYPHER, { term: normalised }, (record) => ({
    kind: String(record.get("kind")) as SearchHit["kind"],
    id: String(record.get("id")),
    label: String(record.get("label")),
    sublabel: String(record.get("sublabel") ?? ""),
  }));
}
