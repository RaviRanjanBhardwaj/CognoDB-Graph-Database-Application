/**
 * Single place where the application talks to CognoDB.
 *
 * Everything else in the codebase goes through `readQuery` / `writeQuery`, so
 * there is exactly one driver, one error-mapping policy, and one spot to reason
 * about connection lifetime.
 */
import neo4j, { Driver, Session, RecordShape } from "neo4j-driver";

export interface DbConfig {
  uri: string;
  user: string;
  password: string;
  database: string;
}

/** Raised when the database cannot be reached or refuses our credentials. */
export class DbUnavailableError extends Error {
  readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "DbUnavailableError";
    this.cause = cause;
  }
}

/** Raised when the connection details are missing from the environment. */
export class DbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbConfigError";
  }
}

export function readConfig(): DbConfig {
  const uri = process.env.COGNODB_URI;
  const user = process.env.COGNODB_USER;
  const password = process.env.COGNODB_PASSWORD;
  const database = process.env.COGNODB_DATABASE || "neo4j";

  const missing = [
    ["COGNODB_URI", uri],
    ["COGNODB_USER", user],
    ["COGNODB_PASSWORD", password],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length) {
    throw new DbConfigError(
      `Missing environment variable(s): ${missing.join(", ")}. ` +
        `Copy .env.example to .env.local and fill in your CognoDB connection details.`,
    );
  }

  return { uri: uri!, user: user!, password: password!, database };
}

export function createDriver(config: DbConfig = readConfig()): Driver {
  return neo4j.driver(
    config.uri,
    neo4j.auth.basic(config.user, config.password),
    {
      // The free c0 tier allows up to 200 connections. Serverless functions can
      // hold several instances at once, so keep each pool small.
      maxConnectionPoolSize: 20,
      connectionAcquisitionTimeout: 15_000,
      maxTransactionRetryTime: 8_000,
      disableLosslessIntegers: true,
    },
  );
}

/*
 * In development Next.js reloads modules on every edit. Caching the driver on
 * globalThis stops each reload from leaking another connection pool.
 */
const globalForDriver = globalThis as unknown as {
  __cognodbDriver?: Driver;
  __cognodbDatabase?: string;
};

export function getDriver(): Driver {
  if (!globalForDriver.__cognodbDriver) {
    const config = readConfig();
    globalForDriver.__cognodbDriver = createDriver(config);
    globalForDriver.__cognodbDatabase = config.database;
  }
  return globalForDriver.__cognodbDriver;
}

function getDatabase(): string {
  return (
    globalForDriver.__cognodbDatabase || process.env.COGNODB_DATABASE || "neo4j"
  );
}

/** Anything the driver throws that means "the database is not usable right now". */
function isUnavailable(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? "";
  return (
    code.startsWith("ServiceUnavailable") ||
    code.startsWith("SessionExpired") ||
    code === "Neo.ClientError.Security.Unauthorized" ||
    code === "Neo.ClientError.Security.AuthenticationRateLimit" ||
    code === "Neo.ClientError.Database.DatabaseNotFound" ||
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/.test(String(error)) ||
    /Could not perform discovery|connection acquisition timed out/i.test(
      String(error),
    )
  );
}

function rethrow(error: unknown): never {
  if (isUnavailable(error)) {
    throw new DbUnavailableError(
      "The graph database is unreachable. Check that the CognoDB instance is running and that the connection details are correct.",
      error,
    );
  }
  throw error;
}

/**
 * Run a read query and map each record. Parameters are always passed as a
 * parameter map -- Cypher is never built by string concatenation.
 */
export async function readQuery<T>(
  cypher: string,
  params: Record<string, unknown>,
  map: (record: RecordShape) => T,
  driver: Driver = getDriver(),
): Promise<T[]> {
  let session: Session | undefined;
  try {
    session = driver.session({ database: getDatabase() });
    const result = await session.executeRead((tx) => tx.run(cypher, params));
    return result.records.map((record) => map(record as RecordShape));
  } catch (error) {
    return rethrow(error);
  } finally {
    await session?.close();
  }
}

export async function writeQuery(
  cypher: string,
  params: Record<string, unknown>,
  driver: Driver,
  database: string,
): Promise<void> {
  let session: Session | undefined;
  try {
    session = driver.session({ database });
    await session.executeWrite((tx) => tx.run(cypher, params));
  } catch (error) {
    rethrow(error);
  } finally {
    await session?.close();
  }
}

/** Lightweight liveness check used by /api/health. */
export async function checkHealth(): Promise<{ ok: true; address: string }> {
  try {
    const info = await getDriver().getServerInfo({ database: getDatabase() });
    return { ok: true, address: info.address ?? "unknown" };
  } catch (error) {
    return rethrow(error);
  }
}

/**
 * The driver returns 64-bit integers. `disableLosslessIntegers` makes them
 * plain numbers, but records coming from aggregations can still arrive as
 * Integer objects, so normalise defensively.
 */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (value == null) return 0;
  if (typeof value === "object" && "toNumber" in (value as object)) {
    return (value as { toNumber(): number }).toNumber();
  }
  return Number(value);
}
