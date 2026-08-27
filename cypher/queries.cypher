// ---------------------------------------------------------------------------
// The six queries the application is built around.
//
// These are the exact strings executed by lib/queries.ts. Every value is bound
// as a parameter ($name, $id, $maxDepth) -- no Cypher in this project is built
// by string concatenation.
//
// Run any of them in the CognoDB console by supplying the parameters listed
// above each query.
// ---------------------------------------------------------------------------


// ===========================================================================
// 1. Portfolio risk                                          (multi-hop, 0..4)
// ---------------------------------------------------------------------------
// For every application, walk its direct dependencies and up to four further
// DEPENDS_ON hops, then collect the advisories attached to anything reached.
//
// Relationally this is one recursive CTE per application plus a pivot -- and it
// still could not tell you *how* the application reaches the package.
// Parameters: none
// ===========================================================================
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
       directDependencies,
       transitiveDependencies,
       vulnerablePackages,
       size([f IN findings WHERE f.severity = 'CRITICAL']) AS criticalCount,
       size([f IN findings WHERE f.severity = 'HIGH']) AS highCount,
       size([f IN findings WHERE f.severity = 'MODERATE']) AS moderateCount,
       size([f IN findings WHERE f.severity = 'LOW']) AS lowCount
ORDER BY a.name;


// ===========================================================================
// 2. Exposure chains                              (shortestPath, the headline)
// ---------------------------------------------------------------------------
// Not "is this application exposed?" but "through which chain?".
// shortestPath returns a path object and the chain of names is read straight
// off it. A relational database can return the fact of reachability; it cannot
// hand you the route.
//
// Real result from the seeded dataset:
//   identity-service > bcrypt > node-pre-gyp > npmlog > gauge > strip-ansi > ansi-regex
//
// Parameters: $name (application name)
// ===========================================================================
MATCH (a:Application { name: $name })
MATCH (v:Vulnerability)-[:AFFECTS]->(vulnerable:Package)
MATCH path = shortestPath((a)-[:USES|DEPENDS_ON*1..6]->(vulnerable))
WITH v, vulnerable, path
RETURN v.id AS vulnerabilityId,
       v.severity AS severity,
       v.cvss AS cvss,
       vulnerable.name AS vulnerablePackage,
       [n IN nodes(path)[1..] | n.name] AS chain,
       length(path) - 1 AS hops
ORDER BY v.cvss DESC, vulnerable.name;


// ===========================================================================
// 3. Bus-factor choke points                       (recursion + aggregation)
// ---------------------------------------------------------------------------
// Packages with exactly one maintainer, ranked by how much of the graph sits
// downstream of them. This is the query that is genuinely awkward in SQL:
// aggregating *over* a recursive traversal, per maintainer.
//
// A single-maintainer package buried four hops down is a supply chain risk
// even when no advisory exists for it today.
//
// Parameters: $limit
// ===========================================================================
MATCH (m:Maintainer)-[:MAINTAINS]->(p:Package)
WITH p, collect(m) AS maintainers
WHERE size(maintainers) = 1
WITH maintainers[0] AS maintainer, p
OPTIONAL MATCH (dependent:Package)-[:DEPENDS_ON*1..4]->(p)
WITH maintainer, p, count(DISTINCT dependent) AS downstream
OPTIONAL MATCH (app:Application)-[:USES]->(:Package)-[:DEPENDS_ON*0..4]->(p)
WITH maintainer, p, downstream, collect(DISTINCT app.name) AS appsForPackage
// Group by maintainer alone: any non-aggregated value left in scope here would
// split a single maintainer across multiple rows.
WITH maintainer,
     collect(p.name) AS soloPackages,
     sum(downstream) AS downstreamPackages,
     collect(appsForPackage) AS appLists
RETURN maintainer.username AS username,
       maintainer.displayName AS displayName,
       soloPackages,
       downstreamPackages,
       reduce(acc = [], list IN appLists |
         acc + [name IN list WHERE NOT name IN acc]) AS affectedApplications
ORDER BY downstreamPackages DESC, username
LIMIT $limit;


// ===========================================================================
// 4. Transitive dependency tree                        (user-adjustable depth)
// ---------------------------------------------------------------------------
// Note the pattern: Cypher does not allow the bounds of a variable-length
// pattern to be parameterised -- [:DEPENDS_ON*1..$depth] is a syntax error.
// The pattern therefore carries a fixed upper bound and the depth the user
// picked is applied as a filter on path length.
//
// Parameters: $name (package), $maxDepth (1-5)
// ===========================================================================

// 4a. reachable packages with their minimum depth
MATCH path = (root:Package { name: $name })-[:DEPENDS_ON*1..5]->(dep:Package)
WHERE length(path) <= $maxDepth
WITH dep, min(length(path)) AS depth
OPTIONAL MATCH (dep)<-[:AFFECTS]-(v:Vulnerability)
RETURN dep.name AS name, depth, collect(v.severity) AS severities
ORDER BY depth, name;

// 4b. the edges that fall entirely inside that set
MATCH path = (root:Package { name: $name })-[:DEPENDS_ON*1..5]->(dep:Package)
WHERE length(path) <= $maxDepth
WITH collect(DISTINCT dep) AS reached, root
WITH reached + [root] AS scope
UNWIND scope AS source
MATCH (source)-[r:DEPENDS_ON]->(target:Package)
WHERE target IN scope
RETURN DISTINCT source.name AS source, target.name AS target,
       r.scope AS scope, r.range AS range;


// ===========================================================================
// 5. Shared upstream between two applications                    (the diamond)
// ---------------------------------------------------------------------------
// Packages both applications reach transitively that neither one declares.
// This is invisible to a package.json diff and painful in SQL: two recursive
// CTEs and an intersection, with the depths carried along.
//
// Parameters: $first, $second (application names), $minDepth, $limit
// ===========================================================================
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
       depthFromFirst,
       depthFromSecond,
       collect(v.id) AS vulnerabilities
ORDER BY size(collect(v.id)) DESC, depthFromFirst + depthFromSecond DESC, name
LIMIT $limit;


// ===========================================================================
// 6. Blast radius of one advisory                        (reverse traversal)
// ---------------------------------------------------------------------------
// Start at the vulnerable package and walk *inbound* DEPENDS_ON edges to find
// everything that inherits the problem. Direction is free in a graph; in SQL
// it means writing the recursion again the other way round.
//
// Parameters: $id (CVE id), $maxDepth
// ===========================================================================
MATCH (v:Vulnerability { id: $id })-[:AFFECTS]->(target:Package)
OPTIONAL MATCH path = (dependent:Package)-[:DEPENDS_ON*1..5]->(target)
WHERE length(path) <= $maxDepth
WITH v, target, dependent, min(length(path)) AS hops
RETURN v.id AS id,
       v.severity AS severity,
       target.name AS packageName,
       collect({ name: dependent.name, hops: hops }) AS dependents;

// 6b. which applications that actually translates to, and by what route
MATCH (v:Vulnerability { id: $id })-[:AFFECTS]->(target:Package)
MATCH (app:Application)
MATCH path = shortestPath((app)-[:USES|DEPENDS_ON*1..6]->(target))
RETURN app.name AS name,
       [n IN nodes(path)[1..] | n.name] AS chain,
       length(path) - 1 AS hops
ORDER BY hops, name;
