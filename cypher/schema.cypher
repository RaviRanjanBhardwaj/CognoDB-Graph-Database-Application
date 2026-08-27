// ---------------------------------------------------------------------------
// DepGraph schema
//
// Applied automatically by `npm run seed`. Kept here as readable documentation
// of the constraints the application relies on.
//
// Uniqueness constraints do double duty: they enforce identity, and they back
// the lookups that every traversal starts from (MATCH (p:Package {name: $name})).
// ---------------------------------------------------------------------------

CREATE CONSTRAINT package_name IF NOT EXISTS
FOR (p:Package) REQUIRE p.name IS UNIQUE;

CREATE CONSTRAINT maintainer_username IF NOT EXISTS
FOR (m:Maintainer) REQUIRE m.username IS UNIQUE;

CREATE CONSTRAINT vulnerability_id IF NOT EXISTS
FOR (v:Vulnerability) REQUIRE v.id IS UNIQUE;

CREATE CONSTRAINT application_name IF NOT EXISTS
FOR (a:Application) REQUIRE a.name IS UNIQUE;


// ---------------------------------------------------------------------------
// Node and relationship shapes
// ---------------------------------------------------------------------------
//
// (:Package      { name, version, ecosystem, description,
//                  weeklyDownloads, license, deprecated })
// (:Maintainer   { username, displayName, githubUrl, joinedAt })
// (:Vulnerability{ id, severity, cvss, title, summary, publishedAt })
// (:Application  { name, team, environment, description })
//
// (:Package)-[:DEPENDS_ON { range, scope }]->(:Package)
// (:Maintainer)-[:MAINTAINS]->(:Package)
// (:Vulnerability)-[:AFFECTS { vulnerableRange, fixedIn }]->(:Package)
// (:Application)-[:USES { }]->(:Package)
//
// DEPENDS_ON is the recursive backbone. Every interesting question in this
// application is a traversal over it of a depth nobody knows in advance.
