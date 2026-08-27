/** Shapes of the JSON files in `data/`, consumed by scripts/seed.ts. */

export type Severity = "CRITICAL" | "HIGH" | "MODERATE" | "LOW";
export type DependencyScope = "prod" | "dev";

export interface DependencySeed {
  name: string;
  range: string;
  scope: DependencyScope;
}

export interface PackageSeed {
  name: string;
  version: string;
  description: string;
  weeklyDownloads: number;
  license: string;
  deprecated: boolean;
  maintainers: string[];
  dependencies: DependencySeed[];
}

export interface MaintainerSeed {
  username: string;
  displayName: string;
  githubUrl: string;
  joinedAt: string;
}

export interface VulnerabilitySeed {
  id: string;
  package: string;
  severity: Severity;
  cvss: number;
  title: string;
  summary: string;
  vulnerableRange: string;
  fixedIn: string | null;
  publishedAt: string;
}

export interface ApplicationSeed {
  name: string;
  team: string;
  environment: string;
  description: string;
  dependencies: string[];
}

/** Shapes returned by the queries in lib/queries.ts and rendered by the UI. */

export interface PackageSummary {
  name: string;
  version: string;
  description: string;
  weeklyDownloads: number;
  license: string;
  deprecated: boolean;
}

export interface MaintainerSummary {
  username: string;
  displayName: string;
  githubUrl: string;
  packageCount: number;
}

export interface VulnerabilitySummary {
  id: string;
  severity: Severity;
  cvss: number;
  title: string;
  summary: string;
  publishedAt: string;
  packageName: string;
  fixedIn: string | null;
  vulnerableRange: string;
}

export interface ApplicationSummary {
  name: string;
  team: string;
  environment: string;
  description: string;
}

/** An application plus its computed exposure, used on the dashboard. */
export interface ApplicationRisk extends ApplicationSummary {
  riskScore: number;
  criticalCount: number;
  highCount: number;
  moderateCount: number;
  lowCount: number;
  vulnerablePackages: number;
  directDependencies: number;
  transitiveDependencies: number;
}

/** One step in a dependency chain from an application to a vulnerable package. */
export interface ExposurePath {
  vulnerabilityId: string;
  severity: Severity;
  cvss: number;
  title: string;
  vulnerablePackage: string;
  fixedIn: string | null;
  /** Ordered package names, starting at the application's direct dependency. */
  chain: string[];
  hops: number;
}

/** A maintainer whose packages sit upstream of a large part of the portfolio. */
export interface ChokePoint {
  username: string;
  displayName: string;
  githubUrl: string;
  soloPackages: string[];
  downstreamPackages: number;
  affectedApplications: string[];
}

/** A node in the dependency tree rendered by the graph view. */
export interface DependencyEdge {
  from: string;
  to: string;
  depth: number;
  scope: DependencyScope;
  range: string;
  toVulnerable: boolean;
  toSeverity: Severity | null;
}

/** A package both applications depend on, reached without either declaring it. */
export interface SharedUpstream {
  packageName: string;
  version: string;
  deprecated: boolean;
  depthFromFirst: number;
  depthFromSecond: number;
  directOfEither: boolean;
  vulnerabilities: string[];
}

export interface PackageDetail {
  package: PackageSummary;
  maintainers: MaintainerSummary[];
  vulnerabilities: VulnerabilitySummary[];
  directDependencies: PackageSummary[];
  directDependents: PackageSummary[];
  usedByApplications: ApplicationSummary[];
}

export interface SearchHit {
  kind: "package" | "application" | "vulnerability";
  id: string;
  label: string;
  sublabel: string;
}
