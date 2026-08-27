import Link from "next/link";
import type { Severity } from "@/lib/types";

/**
 * Deterministic, layered dependency graph rendered as plain SVG.
 *
 * Nodes are placed in columns by hop distance from the root, which is what a
 * reader actually wants to know ("how far away is this?"). A force simulation
 * would move things around on every render and tell them less. No client-side
 * JavaScript is involved: this is a server component that emits static SVG.
 */

export interface GraphNode {
  name: string;
  depth: number;
  severity: Severity | null;
}

export interface GraphEdge {
  from: string;
  to: string;
}

const COLUMN_WIDTH = 210;
const ROW_HEIGHT = 34;
const NODE_WIDTH = 168;
const NODE_HEIGHT = 24;
const PADDING_X = 16;
const PADDING_Y = 20;
/** Beyond this, a single column is truncated with a "+N more" marker. */
const MAX_PER_COLUMN = 14;

const SEVERITY_FILL: Record<Severity, string> = {
  CRITICAL: "var(--color-critical-soft)",
  HIGH: "var(--color-high-soft)",
  MODERATE: "var(--color-moderate-soft)",
  LOW: "var(--color-low-soft)",
};
const SEVERITY_STROKE: Record<Severity, string> = {
  CRITICAL: "var(--color-critical)",
  HIGH: "var(--color-high)",
  MODERATE: "var(--color-moderate)",
  LOW: "var(--color-low)",
};

function truncate(text: string, max = 22): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function GraphView({
  root,
  nodes,
  edges,
  emptyMessage = "No dependencies at this depth.",
}: {
  root: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  emptyMessage?: string;
}) {
  if (!nodes.length) {
    return (
      <p className="px-5 py-10 text-center text-sm text-ink-muted">
        {emptyMessage}
      </p>
    );
  }

  // Column 0 is the root; every other node sits in the column of its depth.
  const columns = new Map<number, GraphNode[]>();
  columns.set(0, [{ name: root, depth: 0, severity: null }]);
  for (const node of nodes) {
    const list = columns.get(node.depth) ?? [];
    list.push(node);
    columns.set(node.depth, list);
  }

  const depths = [...columns.keys()].sort((a, b) => a - b);
  const positions = new Map<string, { x: number; y: number }>();
  const hidden = new Map<number, number>();
  let tallest = 0;

  for (const depth of depths) {
    const all = (columns.get(depth) ?? []).slice().sort((a, b) => {
      // Vulnerable packages first so they are never the ones truncated away.
      if (!!a.severity !== !!b.severity) return a.severity ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const shown = all.slice(0, MAX_PER_COLUMN);
    if (all.length > shown.length) hidden.set(depth, all.length - shown.length);
    tallest = Math.max(tallest, shown.length + (hidden.has(depth) ? 1 : 0));

    shown.forEach((node, index) => {
      positions.set(node.name, {
        x: PADDING_X + depth * COLUMN_WIDTH,
        y: PADDING_Y + index * ROW_HEIGHT,
      });
    });
  }

  const width = PADDING_X * 2 + (depths.length - 1) * COLUMN_WIDTH + NODE_WIDTH;
  const height = PADDING_Y * 2 + Math.max(tallest, 1) * ROW_HEIGHT + 14;

  const drawableEdges = edges.filter(
    (edge) => positions.has(edge.from) && positions.has(edge.to),
  );

  const severityOf = new Map(nodes.map((n) => [n.name, n.severity]));

  return (
    <div className="overflow-x-auto px-5 py-4">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Dependency graph for ${root}, ${nodes.length} packages across ${depths.length - 1} levels`}
        className="max-w-none"
      >
        <g>
          {drawableEdges.map((edge, index) => {
            const from = positions.get(edge.from)!;
            const to = positions.get(edge.to)!;
            const x1 = from.x + NODE_WIDTH;
            const y1 = from.y + NODE_HEIGHT / 2;
            const x2 = to.x;
            const y2 = to.y + NODE_HEIGHT / 2;
            const mid = x1 + (x2 - x1) / 2;
            const vulnerable = Boolean(severityOf.get(edge.to));
            return (
              <path
                key={`${edge.from}->${edge.to}-${index}`}
                d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={
                  vulnerable
                    ? "var(--color-critical)"
                    : "var(--color-border-strong)"
                }
                strokeOpacity={vulnerable ? 0.5 : 0.55}
                strokeWidth={vulnerable ? 1.4 : 1}
              />
            );
          })}
        </g>

        <g>
          {depths.map((depth) => {
            const list = (columns.get(depth) ?? [])
              .slice()
              .sort((a, b) => {
                if (!!a.severity !== !!b.severity) return a.severity ? -1 : 1;
                return a.name.localeCompare(b.name);
              })
              .slice(0, MAX_PER_COLUMN);

            return (
              <g key={depth}>
                {list.map((node) => {
                  const pos = positions.get(node.name);
                  if (!pos) return null;
                  const isRoot = depth === 0;
                  const fill = isRoot
                    ? "var(--color-accent-soft)"
                    : node.severity
                      ? SEVERITY_FILL[node.severity]
                      : "var(--color-surface-muted)";
                  const stroke = isRoot
                    ? "var(--color-accent)"
                    : node.severity
                      ? SEVERITY_STROKE[node.severity]
                      : "var(--color-border)";
                  const text = isRoot
                    ? "var(--color-accent)"
                    : node.severity
                      ? SEVERITY_STROKE[node.severity]
                      : "var(--color-ink-muted)";

                  return (
                    <a
                      key={node.name}
                      href={`/packages/${encodeURIComponent(node.name)}`}
                    >
                      <title>
                        {node.name}
                        {node.severity ? ` — ${node.severity} advisory` : ""}
                      </title>
                      <rect
                        x={pos.x}
                        y={pos.y}
                        width={NODE_WIDTH}
                        height={NODE_HEIGHT}
                        rx={6}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={1}
                      />
                      <text
                        x={pos.x + 9}
                        y={pos.y + NODE_HEIGHT / 2 + 4}
                        fontSize={11.5}
                        fontFamily="var(--font-mono)"
                        fill={text}
                      >
                        {truncate(node.name)}
                      </text>
                    </a>
                  );
                })}

                {hidden.has(depth) && (
                  <text
                    x={PADDING_X + depth * COLUMN_WIDTH + 9}
                    y={PADDING_Y + list.length * ROW_HEIGHT + 14}
                    fontSize={11}
                    fill="var(--color-ink-faint)"
                  >
                    +{hidden.get(depth)} more
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

/** Depth control rendered as links so the page stays a server component. */
export function DepthControl({
  basePath,
  current,
  max = 4,
}: {
  basePath: string;
  current: number;
  max?: number;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="mr-1 text-xs text-ink-muted">Depth</span>
      {Array.from({ length: max }, (_, i) => i + 1).map((depth) => (
        <Link
          key={depth}
          href={`${basePath}?depth=${depth}`}
          scroll={false}
          aria-current={depth === current ? "true" : undefined}
          className={`rounded-md px-2.5 py-1 font-mono text-xs transition-colors ${
            depth === current
              ? "bg-accent text-white"
              : "border border-border text-ink-muted hover:bg-surface-muted"
          }`}
        >
          {depth}
        </Link>
      ))}
    </div>
  );
}
