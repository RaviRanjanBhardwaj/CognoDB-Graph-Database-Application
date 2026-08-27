/**
 * Loads the curated dataset in `data/` into CognoDB.
 *
 *   npm run seed
 *
 * The script is idempotent: it wipes the graph first, so running it twice
 * leaves the database in exactly the same state. It validates the dataset
 * before opening a connection, so a broken reference fails locally and loudly
 * instead of producing a half-built graph.
 */
import { config as loadEnv } from "dotenv";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createDriver, readConfig, writeQuery } from "../lib/neo4j";
import type {
  ApplicationSeed,
  MaintainerSeed,
  PackageSeed,
  VulnerabilitySeed,
} from "../lib/types";

loadEnv({ path: ".env.local", override: true });

const DATA_DIR = join(process.cwd(), "data");

function load<T>(file: string): T {
  return JSON.parse(readFileSync(join(DATA_DIR, file), "utf8")) as T;
}

const packages = load<PackageSeed[]>("packages.json");
const maintainers = load<MaintainerSeed[]>("maintainers.json");
const vulnerabilities = load<VulnerabilitySeed[]>("vulnerabilities.json");
const applications = load<ApplicationSeed[]>("applications.json");

/** Fail before touching the database if the dataset references unknown nodes. */
function validate(): void {
  const packageNames = new Set(packages.map((p) => p.name));
  const maintainerIds = new Set(maintainers.map((m) => m.username));
  const problems: string[] = [];

  if (packageNames.size !== packages.length) {
    problems.push("packages.json contains duplicate names");
  }
  for (const pkg of packages) {
    for (const dep of pkg.dependencies) {
      if (!packageNames.has(dep.name)) {
        problems.push(`${pkg.name} depends on unknown package ${dep.name}`);
      }
    }
    for (const username of pkg.maintainers) {
      if (!maintainerIds.has(username)) {
        problems.push(`${pkg.name} lists unknown maintainer ${username}`);
      }
    }
  }
  for (const vuln of vulnerabilities) {
    if (!packageNames.has(vuln.package)) {
      problems.push(`${vuln.id} affects unknown package ${vuln.package}`);
    }
  }
  for (const app of applications) {
    for (const dep of app.dependencies) {
      if (!packageNames.has(dep)) {
        problems.push(`${app.name} uses unknown package ${dep}`);
      }
    }
  }

  if (problems.length) {
    console.error("Dataset validation failed:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
}

/** Split a list so a single transaction never carries too much payload. */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

const CONSTRAINTS = [
  "CREATE CONSTRAINT package_name IF NOT EXISTS FOR (p:Package) REQUIRE p.name IS UNIQUE",
  "CREATE CONSTRAINT maintainer_username IF NOT EXISTS FOR (m:Maintainer) REQUIRE m.username IS UNIQUE",
  "CREATE CONSTRAINT vulnerability_id IF NOT EXISTS FOR (v:Vulnerability) REQUIRE v.id IS UNIQUE",
  "CREATE CONSTRAINT application_name IF NOT EXISTS FOR (a:Application) REQUIRE a.name IS UNIQUE",
];

async function main() {
  validate();
  console.log(
    `Dataset OK: ${packages.length} packages, ${maintainers.length} maintainers, ` +
      `${vulnerabilities.length} vulnerabilities, ${applications.length} applications.`,
  );

  const config = readConfig();
  const driver = createDriver(config);
  const db = config.database;
  const run = (cypher: string, params: Record<string, unknown> = {}) =>
    writeQuery(cypher, params, driver, db);

  try {
    await driver.getServerInfo({ database: db });
    console.log(`Connected to ${config.uri}`);

    console.log("Clearing existing graph...");
    // Delete in batches so a large existing graph cannot exhaust the 256 MB tier.
    for (;;) {
      const before = await countNodes(driver, db);
      if (before === 0) break;
      await run("MATCH (n) WITH n LIMIT 5000 DETACH DELETE n");
      const after = await countNodes(driver, db);
      if (after === before) break;
    }

    console.log("Applying constraints...");
    for (const constraint of CONSTRAINTS) await run(constraint);

    console.log("Creating nodes...");
    for (const batch of chunk(packages, 100)) {
      await run(
        `UNWIND $rows AS row
         MERGE (p:Package { name: row.name })
         SET p.version = row.version,
             p.description = row.description,
             p.weeklyDownloads = row.weeklyDownloads,
             p.license = row.license,
             p.deprecated = row.deprecated,
             p.ecosystem = 'npm'`,
        { rows: batch },
      );
    }
    await run(
      `UNWIND $rows AS row
       MERGE (m:Maintainer { username: row.username })
       SET m.displayName = row.displayName,
           m.githubUrl = row.githubUrl,
           m.joinedAt = row.joinedAt`,
      { rows: maintainers },
    );
    await run(
      `UNWIND $rows AS row
       MERGE (v:Vulnerability { id: row.id })
       SET v.severity = row.severity,
           v.cvss = row.cvss,
           v.title = row.title,
           v.summary = row.summary,
           v.publishedAt = row.publishedAt`,
      { rows: vulnerabilities },
    );
    await run(
      `UNWIND $rows AS row
       MERGE (a:Application { name: row.name })
       SET a.team = row.team,
           a.environment = row.environment,
           a.description = row.description`,
      { rows: applications },
    );

    console.log("Creating relationships...");
    const dependsOn = packages.flatMap((pkg) =>
      pkg.dependencies.map((dep) => ({
        from: pkg.name,
        to: dep.name,
        range: dep.range,
        scope: dep.scope,
      })),
    );
    for (const batch of chunk(dependsOn, 200)) {
      await run(
        `UNWIND $rows AS row
         MATCH (from:Package { name: row.from })
         MATCH (to:Package { name: row.to })
         MERGE (from)-[r:DEPENDS_ON]->(to)
         SET r.range = row.range, r.scope = row.scope`,
        { rows: batch },
      );
    }

    const maintains = packages.flatMap((pkg) =>
      pkg.maintainers.map((username) => ({ username, name: pkg.name })),
    );
    for (const batch of chunk(maintains, 200)) {
      await run(
        `UNWIND $rows AS row
         MATCH (m:Maintainer { username: row.username })
         MATCH (p:Package { name: row.name })
         MERGE (m)-[:MAINTAINS]->(p)`,
        { rows: batch },
      );
    }

    await run(
      `UNWIND $rows AS row
       MATCH (v:Vulnerability { id: row.id })
       MATCH (p:Package { name: row.package })
       MERGE (v)-[r:AFFECTS]->(p)
       SET r.vulnerableRange = row.vulnerableRange, r.fixedIn = row.fixedIn`,
      { rows: vulnerabilities },
    );

    const uses = applications.flatMap((app) =>
      app.dependencies.map((name) => ({ app: app.name, name })),
    );
    await run(
      `UNWIND $rows AS row
       MATCH (a:Application { name: row.app })
       MATCH (p:Package { name: row.name })
       MERGE (a)-[:USES]->(p)`,
      { rows: uses },
    );

    const summary = await summarise(driver, db);
    console.log("\nSeed complete.");
    console.log("  Nodes");
    for (const [label, count] of summary.labels) {
      console.log(`    ${label.padEnd(16)} ${count}`);
    }
    console.log("  Relationships");
    for (const [type, count] of summary.types) {
      console.log(`    ${type.padEnd(16)} ${count}`);
    }
  } finally {
    await driver.close();
  }
}

async function countNodes(
  driver: ReturnType<typeof createDriver>,
  db: string,
): Promise<number> {
  const session = driver.session({ database: db });
  try {
    const result = await session.executeRead((tx) =>
      tx.run("MATCH (n) RETURN count(n) AS c"),
    );
    return Number(result.records[0].get("c"));
  } finally {
    await session.close();
  }
}

async function summarise(
  driver: ReturnType<typeof createDriver>,
  db: string,
): Promise<{ labels: [string, number][]; types: [string, number][] }> {
  const session = driver.session({ database: db });
  try {
    const nodes = await session.executeRead((tx) =>
      tx.run(
        "MATCH (n) UNWIND labels(n) AS label RETURN label, count(*) AS c ORDER BY label",
      ),
    );
    const rels = await session.executeRead((tx) =>
      tx.run(
        "MATCH ()-[r]->() RETURN type(r) AS type, count(*) AS c ORDER BY type",
      ),
    );
    return {
      labels: nodes.records.map((r) => [r.get("label"), Number(r.get("c"))]),
      types: rels.records.map((r) => [r.get("type"), Number(r.get("c"))]),
    };
  } finally {
    await session.close();
  }
}

main().catch((error) => {
  console.error("\nSeed failed.");
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
