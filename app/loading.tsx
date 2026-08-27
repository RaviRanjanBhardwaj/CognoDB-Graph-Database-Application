import { Card, Skeleton, SkeletonRows } from "@/components/ui";

/**
 * Route-level loading state. Every page in this app queries CognoDB on the
 * server, so this is what a visitor sees while the traversal runs.
 */
export default function Loading() {
  return (
    <>
      <div className="mb-8">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="mt-3 h-4 w-full max-w-xl" />
      </div>
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Card>
        <div className="border-b border-border px-5 py-4">
          <Skeleton className="h-4 w-40" />
        </div>
        <SkeletonRows rows={6} />
      </Card>
    </>
  );
}
