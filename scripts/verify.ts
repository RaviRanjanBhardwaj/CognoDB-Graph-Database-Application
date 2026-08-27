/**
 * Runs every headline query against the seeded database and prints what came
 * back.
 *
 *   npm run verify
 *
 * This exists so the queries are proven against real data before any UI is
 * built on top of them. A query that returns zero rows is reported as a
 * failure: an empty result here means the query or the dataset is wrong.
 */
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local", override: true });

import {
  getApplicationRisk,
  getApplications,
  getBlastRadius,
  getChokePoints,
  getDependencyTree,
  getExposurePaths,
  getGraphStats,
  getPackageDetail,
  getSharedUpstream,
  getVulnerabilities,
  search,
} from "../lib/queries";
import { getDriver } from "../lib/neo4j";

type Check = { name: string; ok: boolean; detail: string };
const checks: Check[] = [];

async function check(
  name: string,
  fn: () => Promise<{ ok: boolean; detail: string }>,
): Promise<void> {
  const started = Date.now();
  try {
    const { ok, detail } = await fn();
    const ms = Date.now() - started;
    checks.push({ name, ok, detail: `${detail}  (${ms}ms)` });
  } catch (error) {
    checks.push({
      name,
      ok: false,
      detail:
        error instanceof Error ? error.message.split("\n")[0] : String(error),
    });
  }
}

async function main() {
  console.log("Verifying queries against the seeded graph...\n");

  await check("graph stats", async () => {
    const s = await getGraphStats();
    return {
      ok: s.packages > 0 && s.dependencies > 0,
      detail: `${s.packages} packages, ${s.dependencies} DEPENDS_ON, ${s.vulnerabilities} CVEs, ${s.applications} apps`,
    };
  });

  await check("Q1 portfolio risk", async () => {
    const rows = await getApplicationRisk();
    const top = rows[0];
    console.log("  Portfolio risk (top 3):");
    for (const r of rows.slice(0, 3)) {
      console.log(
        `    ${r.name.padEnd(18)} score ${String(r.riskScore).padStart(4)}  ` +
          `${r.criticalCount}C/${r.highCount}H/${r.moderateCount}M  ` +
          `${r.transitiveDependencies} deps reached`,
      );
    }
    return {
      ok: rows.length > 0 && top.transitiveDependencies > 0,
      detail: `${rows.length} applications, top = ${top?.name} (${top?.riskScore})`,
    };
  });

  await check("Q2 exposure paths (shortestPath)", async () => {
    const rows = await getExposurePaths("identity-service");
    const multiHop = rows.filter((r) => r.hops >= 2);
    console.log("\n  identity-service exposure chains (first 3 multi-hop):");
    for (const r of multiHop.slice(0, 3)) {
      console.log(
        `    ${r.vulnerabilityId} ${r.severity} -> identity-service > ${r.chain.join(" > ")}`,
      );
    }
    return {
      ok: rows.length > 0 && multiHop.length > 0,
      detail: `${rows.length} chains, ${multiHop.length} of them 2+ hops`,
    };
  });

  await check("Q3 bus-factor choke points", async () => {
    const rows = await getChokePoints(5);
    console.log("\n  Choke points (top 3):");
    for (const r of rows.slice(0, 3)) {
      console.log(
        `    ${r.username.padEnd(14)} ${r.downstreamPackages} downstream, ` +
          `${r.soloPackages.length} solo packages, ${r.affectedApplications.length} apps`,
      );
    }
    return {
      ok: rows.length > 0 && rows[0].downstreamPackages > 0,
      detail: `${rows.length} maintainers, top = ${rows[0]?.username} (${rows[0]?.downstreamPackages} downstream)`,
    };
  });

  await check("Q4 dependency tree (depth 3)", async () => {
    const tree = await getDependencyTree("express", 3);
    const deepest = Math.max(0, ...tree.nodes.map((n) => n.depth));
    return {
      ok: tree.nodes.length > 0 && tree.edges.length > 0 && deepest >= 2,
      detail: `express -> ${tree.nodes.length} nodes, ${tree.edges.length} edges, deepest ${deepest}`,
    };
  });

  await check("Q5 shared upstream", async () => {
    const rows = await getSharedUpstream("payments-api", "mobile-bff", {
      minDepth: 1,
    });
    console.log("\n  Shared upstream payments-api / mobile-bff (first 3):");
    for (const r of rows.slice(0, 3)) {
      console.log(
        `    ${r.packageName.padEnd(18)} depth ${r.depthFromFirst}/${r.depthFromSecond}` +
          (r.vulnerabilities.length
            ? `  [${r.vulnerabilities.join(", ")}]`
            : ""),
      );
    }
    return {
      ok: rows.length > 0,
      detail: `${rows.length} shared transitive packages`,
    };
  });

  await check("Q6 blast radius", async () => {
    const blast = await getBlastRadius("CVE-2021-44906");
    if (!blast) return { ok: false, detail: "no result for CVE-2021-44906" };
    console.log("\n  CVE-2021-44906 blast radius:");
    console.log(
      `    affects ${blast.vulnerability.packageName}, ` +
        `${blast.dependents.length} downstream packages, ` +
        `${blast.applications.length} applications`,
    );
    for (const app of blast.applications.slice(0, 3)) {
      console.log(`    ${app.name} <- ${app.chain.join(" > ")}`);
    }
    return {
      ok: blast.dependents.length > 0 && blast.applications.length > 0,
      detail: `${blast.dependents.length} packages, ${blast.applications.length} apps`,
    };
  });

  await check("package detail", async () => {
    const detail = await getPackageDetail("express");
    return {
      ok: !!detail && detail.directDependencies.length > 0,
      detail:
        `express: ${detail?.directDependencies.length} deps, ` +
        `${detail?.directDependents.length} dependents, ${detail?.maintainers.length} maintainers`,
    };
  });

  await check("vulnerability list", async () => {
    const rows = await getVulnerabilities();
    return {
      ok: rows.length > 0 && rows[0].affectedApplications >= 0,
      detail: `${rows.length} CVEs, widest = ${rows[0]?.id} (${rows[0]?.affectedApplications} apps)`,
    };
  });

  await check("application list", async () => {
    const rows = await getApplications();
    return { ok: rows.length > 0, detail: `${rows.length} applications` };
  });

  await check("search", async () => {
    const rows = await search("express");
    return { ok: rows.length > 0, detail: `${rows.length} hits for "express"` };
  });

  console.log("\nResults");
  console.log("-------");
  for (const { name, ok, detail } of checks) {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(34)} ${detail}`);
  }
  const failed = checks.filter((c) => !c.ok);
  console.log(
    `\n${checks.length - failed.length}/${checks.length} checks passed.`,
  );

  await getDriver().close();
  if (failed.length) process.exit(1);
}

main().catch(async (error) => {
  console.error("\nVerification failed to run.");
  console.error(error instanceof Error ? error.message : error);
  try {
    await getDriver().close();
  } catch {
    /* already closed */
  }
  process.exit(1);
});
