/**
 * Connection probe.
 *
 * Run this before anything else touches the database:
 *   npm run ping
 *
 * It answers the questions the rest of the codebase depends on:
 *   - does the bolt+s TLS handshake and auth succeed?
 *   - what server version is behind CognoDB?
 *   - are uniqueness constraints supported (schema.cypher depends on this)?
 *   - does shortestPath() work (query 2 depends on this)?
 *   - do variable-length patterns work (queries 1, 3, 4, 5, 6 depend on this)?
 *
 * Every probe is isolated so one unsupported feature reports itself instead of
 * aborting the run.
 */
import "dotenv/config";
import { config as loadEnv } from "dotenv";
import neo4j from "neo4j-driver";

loadEnv({ path: ".env.local", override: true });

const URI = process.env.COGNODB_URI;
const USER = process.env.COGNODB_USER;
const PASSWORD = process.env.COGNODB_PASSWORD;
const DATABASE = process.env.COGNODB_DATABASE || "neo4j";

if (!URI || !USER || !PASSWORD) {
  console.error(
    "Missing connection details. Copy .env.example to .env.local and fill in COGNODB_URI, COGNODB_USER and COGNODB_PASSWORD.",
  );
  process.exit(1);
}

type ProbeResult = { name: string; ok: boolean; detail: string };
const results: ProbeResult[] = [];

async function probe(name: string, fn: () => Promise<string>): Promise<void> {
  try {
    results.push({ name, ok: true, detail: await fn() });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, detail: message.split("\n")[0] });
  }
}

async function main() {
  const driver = neo4j.driver(URI!, neo4j.auth.basic(USER!, PASSWORD!), {
    // The free c0 tier allows up to 200 connections; stay well under it.
    maxConnectionPoolSize: 20,
    connectionAcquisitionTimeout: 15_000,
  });

  try {
    const serverInfo = await driver.getServerInfo({ database: DATABASE });
    console.log(`Connected to ${serverInfo.address}`);
    console.log(`Protocol version: ${serverInfo.protocolVersion}`);
    if (serverInfo.agent) console.log(`Server agent: ${serverInfo.agent}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("\nCould not connect to CognoDB.");
    console.error(message);
    await driver.close();
    process.exit(1);
  }

  const session = driver.session({ database: DATABASE });

  await probe("basic query", async () => {
    const r = await session.executeRead((tx) =>
      tx.run("RETURN $greeting AS greeting", { greeting: "ok" }),
    );
    return String(r.records[0].get("greeting"));
  });

  await probe("current node count", async () => {
    const r = await session.executeRead((tx) =>
      tx.run("MATCH (n) RETURN count(n) AS c"),
    );
    return `${r.records[0].get("c").toString()} nodes already present`;
  });

  await probe("SHOW CONSTRAINTS", async () => {
    const r = await session.executeRead((tx) => tx.run("SHOW CONSTRAINTS"));
    return `${r.records.length} existing constraint(s)`;
  });

  await probe("CREATE CONSTRAINT ... IS UNIQUE", async () => {
    await session.executeWrite((tx) =>
      tx.run(
        "CREATE CONSTRAINT probe_unique IF NOT EXISTS FOR (p:__Probe) REQUIRE p.id IS UNIQUE",
      ),
    );
    await session.executeWrite((tx) =>
      tx.run("DROP CONSTRAINT probe_unique IF EXISTS"),
    );
    return "supported";
  });

  await probe("UNWIND + MERGE", async () => {
    await session.executeWrite((tx) =>
      tx.run(
        "UNWIND $rows AS row MERGE (p:__Probe {id: row.id}) SET p.name = row.name",
        {
          rows: [
            { id: "a", name: "alpha" },
            { id: "b", name: "beta" },
          ],
        },
      ),
    );
    return "supported";
  });

  await probe("variable-length path *1..3", async () => {
    await session.executeWrite((tx) =>
      tx.run(
        "MATCH (a:__Probe {id:'a'}), (b:__Probe {id:'b'}) MERGE (a)-[:__PROBE_EDGE]->(b)",
      ),
    );
    const r = await session.executeRead((tx) =>
      tx.run(
        "MATCH (a:__Probe {id:'a'})-[:__PROBE_EDGE*1..3]->(x) RETURN count(x) AS c",
      ),
    );
    return `traversed to ${r.records[0].get("c").toString()} node(s)`;
  });

  await probe("shortestPath()", async () => {
    const r = await session.executeRead((tx) =>
      tx.run(
        `MATCH (a:__Probe {id:'a'}), (b:__Probe {id:'b'})
         MATCH path = shortestPath((a)-[:__PROBE_EDGE*1..5]->(b))
         RETURN length(path) AS len`,
      ),
    );
    return `path length ${r.records[0].get("len").toString()}`;
  });

  await probe("path functions (nodes/relationships)", async () => {
    const r = await session.executeRead((tx) =>
      tx.run(
        `MATCH path = (a:__Probe {id:'a'})-[:__PROBE_EDGE*1..5]->(b:__Probe {id:'b'})
         RETURN size(nodes(path)) AS n, size(relationships(path)) AS r LIMIT 1`,
      ),
    );
    return `${r.records[0].get("n").toString()} nodes / ${r.records[0]
      .get("r")
      .toString()} rels`;
  });

  await probe("CALL { ... } subquery", async () => {
    const r = await session.executeRead((tx) =>
      tx.run(
        "MATCH (p:__Probe) CALL { WITH p RETURN p.name AS n } RETURN count(n) AS c",
      ),
    );
    return `${r.records[0].get("c").toString()} row(s)`;
  });

  // Clean up everything this probe created.
  await probe("cleanup", async () => {
    await session.executeWrite((tx) =>
      tx.run("MATCH (p:__Probe) DETACH DELETE p"),
    );
    return "probe nodes removed";
  });

  await session.close();
  await driver.close();

  console.log("\nFeature probes");
  console.log("--------------");
  for (const { name, ok, detail } of results) {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(38)} ${detail}`);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(
    `\n${results.length - failed.length}/${results.length} probes passed.`,
  );
  if (failed.length) {
    console.log(
      "Unsupported features above must be worked around before writing queries that use them.",
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
