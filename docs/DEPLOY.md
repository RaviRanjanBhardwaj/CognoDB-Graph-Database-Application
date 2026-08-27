# Deploying DepGraph

The application is a standard Next.js app with no server-side state of its own —
everything lives in CognoDB. Any host that runs Next.js will work; these are the
instructions for Vercel's free tier, which needs no configuration file.

## Before you start

Your CognoDB instance must be running and seeded:

```bash
npm run ping    # confirms the instance is reachable
npm run seed    # loads the dataset
npm run verify  # confirms every query returns real rows
```

The hosted app reads from that same instance, so **it has to stay up for the
demo link to work.**

## Deploy to Vercel

1. Push this repository to GitHub.
2. Go to [vercel.com/new](https://vercel.com/new) and import the repository.
   Vercel detects Next.js automatically — leave the build settings alone.
3. Before the first deploy, open **Environment Variables** and add three:

   | Name | Value |
   |---|---|
   | `COGNODB_URI` | `bolt+s://<instance-id>.databases.cognodb.com` |
   | `COGNODB_USER` | `cognodb` |
   | `COGNODB_PASSWORD` | your saved instance password |

   Add them to **Production**, **Preview** and **Development** so preview
   deployments work too. `COGNODB_DATABASE` is optional and defaults to `neo4j`.

4. Deploy. The first build takes about a minute.

## Verifying the deployment

Visit `https://<your-app>.vercel.app/api/health`. A healthy deployment returns:

```json
{ "status": "up", "address": "db-xxxxxxxx.<region>.databases.cognodb.com:7687" }
```

If it returns `503` with a `message`, the app is running but cannot reach the
database — check the three environment variables, and confirm the instance is
still running in the CognoDB console. The header indicator in the UI shows the
same status as a coloured dot.

## Notes

**Connection pooling.** Every serverless invocation can create its own driver
instance. The pool is capped at 20 connections per instance in `lib/neo4j.ts`,
which stays comfortably under the free tier's 200-connection limit even with
several concurrent lambdas. If you scale beyond that, lower `maxConnectionPoolSize`.

**Cold starts.** Every page is dynamically rendered (`force-dynamic`) because
the graph is live data. The first request after a cold start pays both the
lambda start and the Bolt handshake — expect roughly two seconds, then well
under one.

**Region.** Put the Vercel deployment in a region near your CognoDB instance.
Each page runs several traversals, and cross-continent round trips are the
dominant cost if they are far apart.

**Secrets.** `.env.local` is gitignored and must never be committed. The
committed `.env.example` contains placeholders only.
