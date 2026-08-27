import { DbConfigError, DbUnavailableError } from "./neo4j";

/**
 * Result of loading data for a page.
 *
 * Pages need to render an explanation when CognoDB is unreachable, but wrapping
 * a component body in try/catch conflates "this query failed" with "rendering
 * threw" -- and React wants render-time failures handled by an error boundary,
 * not a local catch.
 *
 * So the catch lives here, outside any component: `load` turns the two expected
 * database failures into a value the page can branch on, and lets every other
 * error (including Next's `notFound()` signal) propagate untouched.
 */
export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };

export async function load<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof DbUnavailableError || error instanceof DbConfigError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}
