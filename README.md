# DepGraph — open source supply chain risk explorer

A web application for a platform team that owns several services and needs to
answer one question quickly when an advisory drops:

> **Which of our applications does this actually reach, and through which
> dependency chain?**

Built on [CognoDB](https://console.cognodb.com), a managed graph database
speaking openCypher over Bolt, driven by the official `neo4j-driver`.

![Dashboard](docs/screenshots/dashboard.png)

---

## The problem

A vulnerability is announced in `ansi-regex`. Nobody on the team has ever
installed `ansi-regex`. It is still in production, six levels down:

```
identity-service → bcrypt → node-pre-gyp → npmlog → gauge → strip-ansi → ansi-regex
```

`npm ls` can print that tree for one project. It cannot tell you which of your
eight services are affected, rank them by severity, or tell you that the same
lone maintainer sits upstream of thirty-five packages your portfolio depends on.
Those are the questions DepGraph answers, and every one of them is a traversal
of unknown depth.

## Why a graph database?

The data here is not rows; it is a network whose interesting properties only
appear when you walk it.

**1. The depth is unknown at query time.** `DEPENDS_ON` is recursive and
unbounded. In SQL every question becomes a recursive CTE over a self-joined edge
table — a `WITH RECURSIVE` with a manual visited-set to stop cycles, re-written
per direction and per question. In Cypher it is `-[:DEPENDS_ON*1..5]->`, and the
planner handles the traversal.

**2. Relational joins cannot return a path.** This is the decisive one. A
recursive CTE can tell you *that* `identity-service` reaches `ansi-regex`. It
cannot hand back the route without accumulating a string or array column by hand
and parsing it out again. `shortestPath()` returns a first-class path object, so
the exact chain is read directly off the result:

```cypher
MATCH path = shortestPath((a)-[:USES|DEPENDS_ON*1..6]->(vulnerable))
RETURN [n IN nodes(path)[1..] | n.name] AS chain
```

The entire UI is built on showing users *why* they are exposed, not just *that*
they are. That feature does not exist without paths.

**3. Direction is free.** "What does this depend on?" and "what depends on this?"
are the same edge read two ways — `-[:DEPENDS_ON]->` versus `<-[:DEPENDS_ON]-`.
In SQL, the blast-radius query is a second recursion written the other way round.

**4. Aggregating over a traversal stays readable.** The bus-factor query finds
single-maintainer packages, counts everything transitively downstream of each,
and rolls that up per maintainer. That is aggregation *over* recursion — where
recursive SQL becomes genuinely hard to write and harder to maintain.

**Where relational would win:** counting versions, storing download timeseries,
or anything that scans one entity type in bulk. This application does none of
those. Its entire value is in the edges.

---

## Data model

```mermaid
graph LR
  APP["<b>:Application</b><br/>name (unique)<br/>team<br/>environment<br/>description"]
  PKG["<b>:Package</b><br/>name (unique)<br/>version<br/>ecosystem<br/>description<br/>weeklyDownloads<br/>license<br/>deprecated"]
  MNT["<b>:Maintainer</b><br/>username (unique)<br/>displayName<br/>githubUrl<br/>joinedAt"]
  VUL["<b>:Vulnerability</b><br/>id (unique)<br/>severity<br/>cvss<br/>title<br/>summary<br/>publishedAt"]

  APP -->|"USES"| PKG
  PKG -->|"DEPENDS_ON<br/>{range, scope}"| PKG
  MNT -->|"MAINTAINS"| PKG
  VUL -->|"AFFECTS<br/>{vulnerableRange, fixedIn}"| PKG
```

`DEPENDS_ON` is the recursive backbone — a self-referencing edge on `Package`.
Everything else hangs off it. Note that `Vulnerability` points *at* a package
rather than at an application: exposure is derived by traversal, never stored.
That is the whole design. Nothing in the database records "identity-service is
vulnerable"; it is computed from the shape of the graph every time.

**Seeded scale:** 365 nodes, 737 relationships.

| Label | Count | | Relationship | Count |
|---|---:|---|---|---:|
| `Package` | 280 | | `DEPENDS_ON` | 365 |
| `Maintainer` | 50 | | `MAINTAINS` | 291 |
| `Vulnerability` | 27 | | `USES` | 54 |
| `Application` | 8 | | `AFFECTS` | 27 |

### About the dataset

Package names, versions and dependency relationships mirror the real npm
ecosystem, and the advisory identifiers are **real, published CVEs** matched to
the packages they genuinely affected, with accurate `fixedIn` versions.

**Maintainer identities are synthetic.** The bus-factor feature makes risk
claims about maintainers, and attaching those to real named people would be
unfair and inaccurate. The handles in `data/maintainers.json` are invented.

This is a curated illustrative snapshot for demonstrating graph traversal — it
is not a live security feed, and should not be used to make real remediation
decisions.

---

## Setup

### 1. Create a CognoDB instance

1. Sign up at [console.cognodb.com/signup](https://console.cognodb.com/signup)
   (free tier, no credit card).
2. Create a free **c0** instance and pick a region. It provisions in about a
   minute.
3. Copy the connection details from the "Instance created" screen. **The
   password is shown exactly once** — save it immediately.

### 2. Configure and run

```bash
npm install
cp .env.example .env.local   # then fill in your connection details
```

`.env.local` (never committed — `.gitignore` covers `.env*`):

```
COGNODB_URI=bolt+s://<instance-id>.databases.cognodb.com
COGNODB_USER=cognodb
COGNODB_PASSWORD=<your-generated-password>
COGNODB_DATABASE=neo4j
```

```bash
npm run ping     # verify the connection before anything else
npm run seed     # load the dataset (wipes the graph first, so it is idempotent)
npm run verify   # run all six headline queries against the seeded data
npm run dev      # http://localhost:3000
```

`npm run ping` is worth running first on a new instance: it checks the TLS
handshake, authentication, server version, and whether uniqueness constraints
and `shortestPath()` are supported, reporting each independently.

> **Warning:** `npm run seed` begins with `MATCH (n) DETACH DELETE n`. Point it
> at a database you are happy to erase.

---

## The queries

All six live in [`lib/queries.ts`](lib/queries.ts) and are reproduced with
commentary in [`cypher/queries.cypher`](cypher/queries.cypher). Every value is
bound as a parameter — there is no string-concatenated Cypher in this project.

### 1. Portfolio risk — *multi-hop*

For each application, walks direct dependencies plus four further `DEPENDS_ON`
hops and collects every advisory attached to anything reached, bucketed by
severity. Drives the dashboard ranking.

### 2. Exposure chains — *`shortestPath`, the headline query*

The reason this is a graph application. Returns the shortest path from an
application to each vulnerable package it can reach, as a path object:

```cypher
MATCH (a:Application { name: $name })
MATCH (v:Vulnerability)-[:AFFECTS]->(vulnerable:Package)
MATCH path = shortestPath((a)-[:USES|DEPENDS_ON*1..6]->(vulnerable))
RETURN v.id AS vulnerabilityId,
       [n IN nodes(path)[1..] | n.name] AS chain,
       length(path) - 1 AS hops
```

Real output from the seeded graph:

```
CVE-2021-3807  HIGH   identity-service > bcrypt > node-pre-gyp > npmlog > gauge > strip-ansi > ansi-regex
CVE-2022-3517  HIGH   identity-service > bcrypt > node-pre-gyp > rimraf > glob > minimatch
CVE-2021-37713 HIGH   identity-service > bcrypt > node-pre-gyp > tar
```

### 3. Bus-factor choke points — *aggregation over recursion*

Finds packages with exactly one maintainer, counts everything transitively
downstream of each, and rolls that up per maintainer. Surfaces structural risk
that has nothing to do with any current advisory: one maintainer in this dataset
is the sole owner of 35 packages that 7 of 8 applications sit downstream of.

### 4. Transitive dependency tree — *user-adjustable depth*

Powers the graph view on a package page, with a 1–4 depth control.

> **A real Cypher constraint worth knowing:** the bounds of a variable-length
> pattern cannot be parameterised. `[:DEPENDS_ON*1..$depth]` is a syntax error.
> The pattern therefore carries a fixed upper bound and the user's depth is
> applied as `WHERE length(path) <= $maxDepth`, keeping the query parameterised
> rather than assembled from strings.

### 5. Shared upstream — *the diamond*

Given two applications, finds packages both reach transitively that neither
declares. Invisible to a `package.json` diff; two recursive CTEs and an
intersection in SQL.

### 6. Blast radius — *reverse traversal*

Starts at a vulnerable package and walks **inbound** `DEPENDS_ON` edges to find
everything inheriting the problem, then resolves that to affected applications
with the chain for each.

---

## Screenshots

### Dashboard

Portfolio ranked by severity-weighted risk, advisories ranked by how far they
actually spread, and the bus-factor table underneath.

![Dashboard](docs/screenshots/dashboard.png)

### Other views

Run the app and visit these — each one is a screenshot worth adding to
`docs/screenshots/`:

| Route | What it shows |
|---|---|
| `/applications/identity-service` | Every exposure chain, transitive findings separated from direct ones. The six-hop `ansi-regex` chain is here. |
| `/vulnerabilities/CVE-2021-44906` | Impacted applications with the route to each, plus the blast-radius graph. |
| `/packages/express?depth=3` | Layered dependency tree with an adjustable depth control; red nodes carry advisories. |

---

## Architecture

```
app/
  page.tsx                      dashboard
  applications/[name]/page.tsx  exposure chains + shared-upstream comparison
  packages/[name]/page.tsx      dependency tree + dependents + maintainers
  vulnerabilities/[id]/page.tsx blast radius
  api/health/route.ts           liveness, backs the header indicator
  api/search/route.ts           typeahead across packages, apps and advisories
  loading.tsx  error.tsx  not-found.tsx
components/
  GraphView.tsx                 deterministic layered SVG graph
  SearchBar.tsx                 debounced typeahead (client)
  ConnectionIndicator.tsx       polls /api/health (client)
  ui.tsx                        cards, badges, empty/error states, chain trail
lib/
  neo4j.ts                      driver singleton, error mapping, read/write helpers
  queries.ts                    every Cypher query, parameterised and typed
  risk.ts                       severity weighting
  types.ts                      seed and query result shapes
scripts/
  ping.ts    connection and feature probe
  seed.ts    validate dataset, wipe, apply constraints, batch load
  verify.ts  run all six queries against live data
data/        the curated dataset
cypher/      schema.cypher, queries.cypher
```

### Notes on the engineering

**One place talks to the database.** `lib/neo4j.ts` owns the driver, the session
lifecycle, and the error policy. Everything else calls `readQuery`. The driver is
cached on `globalThis` so Next.js hot reloads do not leak connection pools, and
the pool is capped at 20 to stay well under the free tier's 200-connection limit.

**Errors are typed, not stringly.** Driver failures are mapped to
`DbUnavailableError` (unreachable, refused credentials, DNS failure) or
`DbConfigError` (missing environment variables). Pages catch these specifically
and render an explanation of what to check; `/api/health` returns 503 and the
header indicator flips to *Offline*. A visitor never sees a driver stack trace.

**Every surface has three states.** Loading skeletons via `loading.tsx`, real
empty states ("no known exposure" reads very differently from "failed to load"),
and the error state above.

**No graph-visualisation dependency.** `GraphView` is hand-rolled SVG with a
deterministic layout — nodes in columns by hop distance. A force simulation
would move on every render and communicate less; this also removes an entire
class of bundle and SSR failures. It is a server component, so the graph ships
as static markup with no client JavaScript.

**The graph is rendered server-side.** Every page is a React Server Component
querying CognoDB directly, so no query result crosses the network to the client
except the search typeahead.

---

## Deployment

See [`docs/DEPLOY.md`](docs/DEPLOY.md). Deploys to Vercel's free tier: import the
repository, set the three `COGNODB_*` environment variables, deploy. The
instance must stay running for the hosted demo to work.

## Verification

```bash
npm run ping     # 10 connection and feature probes
npm run seed     # prints node and relationship counts; re-run to prove idempotency
npm run verify   # 11 checks, all six headline queries against live data
npm run build    # clean production build
```

`npm run verify` treats an empty result as a failure — a query returning zero
rows means the query or the dataset is wrong, and that should not pass silently.
