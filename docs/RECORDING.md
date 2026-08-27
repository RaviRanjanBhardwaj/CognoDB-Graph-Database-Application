# Screen recording — shot list

The assignment asks for a short screen recording alongside the repository. Aim
for **90 seconds to 2 minutes**. The goal is to show that the graph is doing
real work, not to tour every screen.

Record at 1440×900 or larger so the dependency chains stay readable. Seed the
database first (`npm run seed`) so the numbers match the README.

---

### 1. The problem (0:00–0:15)

Open the dashboard. Say what the application is for in one sentence:

> "Eight services, 280 packages. When an advisory drops, which of our services
> does it actually reach?"

Point at **Applications exposed 7/8** and the risk ranking. Note that
`events-ingestor` is clean while `internal-admin` scores 230 — the ranking comes
from walking the graph, not from counting direct dependencies.

### 2. The headline query (0:15–0:50) — *the important one*

Click **identity-service**. Scroll to **Exposure chains** and stop on:

```
identity-service > bcrypt > node-pre-gyp > npmlog > gauge > strip-ansi > ansi-regex
```

This is the moment worth dwelling on. Say plainly:

> "Nobody installed `ansi-regex`. It's six levels down, and the app is exposed
> through it. This chain is a `shortestPath` result — a relational database can
> tell you *that* you're affected, but it can't hand back the route."

Point out that transitive findings are separated from direct ones, because they
are remediated differently.

### 3. Reverse traversal (0:50–1:10)

Click through to a CVE — `CVE-2021-44906` (minimist) is a good one. Show
**Impacted applications**, each with its own chain, then the blast-radius graph
below it.

> "Same edges, walked the other way. In SQL this is a second recursive query
> written backwards; here it's just a direction change."

### 4. Depth control (1:10–1:30)

Go to a package with a deep tree — `/packages/express`. Step the depth control
from 1 to 4 and let the graph grow. Mention the red nodes are the ones carrying
advisories.

Optional, if you want to show engineering judgement: mention that Cypher does
not allow a variable-length bound to be parameterised, so the depth is applied
as a filter on path length rather than by building the query as a string.

### 5. Something only a graph shows (1:30–1:50)

Either:

- **Bus-factor** — back on the dashboard, the choke-points table. One maintainer
  is the sole owner of 35 packages that 7 of 8 applications sit downstream of.
  No advisory exists for any of them; the risk is structural.
- **Shared upstream** — on an application page, pick another app to compare.
  Packages both reach that neither declares.

### 6. Close (1:50–2:00)

Optionally show the header status dot and mention that if CognoDB goes away the
app degrades to an explanatory error state rather than a stack trace.

---

## Practical notes

- **Turn off notifications** before recording.
- **Seed first.** If the numbers differ from the README, re-run `npm run seed`.
- **Record the deployed URL, not localhost**, if the hosted demo is live — it
  doubles as proof the deployment works.
- Don't narrate the file structure. Show the product; the code is in the repo.

## Tools

- **Windows** — Xbox Game Bar (`Win`+`G`), or ScreenToGif for a silent clip.
- **macOS** — `Cmd`+`Shift`+`5`.
- **Cross-platform** — OBS Studio, or Loom for a shareable link.

Upload to Loom, Google Drive or YouTube (unlisted) and put the link in the
submission email next to the repository URL.
