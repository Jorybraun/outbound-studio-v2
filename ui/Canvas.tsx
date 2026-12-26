"use client";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  BaseEdge,
  useReactFlow,
  type EdgeProps,
  type NodeProps,
  type Viewport,
} from "@xyflow/react";
import {
  Building2,
  ChevronRight,
  ClipboardCheck,
  Database,
  FileSpreadsheet,
  GitBranch,
  Layers3,
  ListChecks,
  LocateFixed,
  Maximize,
  Minus,
  Plus,
  ShieldCheck,
  Square,
  Waypoints,
  Workflow,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { NodeSpec, Spec, Trace, Run } from "../lib/contract";
import { ordered } from "../lib/graph";
import { total } from "./helpers";
export const icons = {
  market: LocateFixed,
  read: FileSpreadsheet,
  match: Building2,
  check: ShieldCheck,
  save: Database,
  review: ClipboardCheck,
  filter: GitBranch,
  stop: Square,
  root: Layers3,
};
export const types = {
  market: "Market",
  read: "Source",
  match: "Identity",
  check: "Evaluation",
  review: "Review",
  save: "Action",
  filter: "Condition",
  stop: "Exit",
  root: "Workflow",
};
export const output = {
  market: "Market criteria",
  read: "Source records",
  match: "Distinct accounts",
  check: "Eligible accounts",
  review: "Review queue",
  save: "Company list",
  filter: "Segment",
  stop: "Excluded records",
  root: "Companies",
};
type Props = {
  spec: Spec;
  child: boolean;
  chosen: string;
  run?: Run;
  events: Trace[];
  cursor: number;
  select: (id: string) => void;
  open: () => void;
  insert: (id: string) => void;
  results: () => void;
  locked: boolean;
};
type Tile = {
  id: string;
  kind: keyof typeof icons;
  title: string;
  footer: string;
  chips: string[];
  n: number;
  selected: boolean;
  state: string;
  activate: () => void;
  more: () => void;
  ports: Set<string>;
};
function Card({ data }: { data: Tile }) {
  const {
    id,
    kind,
    title,
    n,
    chips,
    footer,
    state,
    selected,
    activate,
    more,
    ports,
  } = data;
  const Symbol = icons[kind];
  return (
    <div
      className={
        "tile " +
        (kind === "stop" ? "stop " : "") +
        (selected ? "selected " : "") +
        (state === "Running" ? "pulse" : "")
      }
      data-id={id}
    >
      {Array.from(ports).map((side) => (
        <Handle
          key={side}
          type={side[0] === "s" ? "source" : "target"}
          id={side}
          position={side.slice(1) as Position}
          isConnectable={false}
        />
      ))}
      {kind === "stop" ? (
        <button onClick={activate}>
          <Square size={12} />
          {title}
        </button>
      ) : (
        <>
          <button
            className="tilehead"
            onClick={activate}
            aria-pressed={selected}
            aria-label={title}
          >
            <span className="line mono">
              <b>{String(n).padStart(2, "0")}</b>
              <span className="stem" />
              {types[kind].toUpperCase()}
              <span className={"state " + state.toLowerCase()}>
                <i />
                {state}
              </span>
            </span>
            <span className="line tiletitle">
              <span className="icon">
                <Symbol />
              </span>
              <strong>{title}</strong>
            </span>
            <span className="chips">
              {chips.map((t, i) => (
                <span key={i}>{t}</span>
              ))}
            </span>
          </button>
          <button
            className="tilefooter mono"
            aria-label={kind === "save" ? "Inspect list output" : undefined}
            onClick={more}
          >
            {kind === "root" ? (
              <Workflow />
            ) : kind === "review" ? (
              <ListChecks />
            ) : kind === "save" ? (
              <Database />
            ) : (
              <Waypoints />
            )}
            <span>{footer}</span>
            <ChevronRight />
          </button>
        </>
      )}
    </div>
  );
}
function Path(props: EdgeProps) {
  const { sourceX: x, sourceY: y, targetX: a, targetY: b, id } = props;
  const { route, caption, active, add } = props.data as {
    route: string;
    caption: string;
    active: boolean;
    add?: () => void;
  };
  const bend = route === "review" || route === "branch";
  const mid = route === "branch" ? y - 58 : y + 56;
  const path =
    route === "side"
      ? "M " + x + " " + y + " V " + (b - 40) + " H " + a + " V " + b
      : bend
        ? "M " +
          x +
          " " +
          y +
          " V " +
          (mid + (route === "branch" ? 10 : -10)) +
          " Q " +
          x +
          " " +
          mid +
          " " +
          (x - 10) +
          " " +
          mid +
          " H " +
          (a + 10) +
          " Q " +
          a +
          " " +
          mid +
          " " +
          a +
          " " +
          (mid + 10) +
          " V " +
          b
        : "M " + x + " " + y + " L " + a + " " + b;
  const lx = route === "branch" ? x - 69 : (x + a) / 2,
    ly = bend
      ? mid
      : x === a && route === "line"
        ? (y + b) / 2 + 23
        : (y + b) / 2;
  const rot = bend || route === "side" || x === a ? 90 : x > a ? 180 : 0;
  return (
    <g
      className={
        "link " +
        (active ? "visited " : "") +
        (bend || route === "stop" ? "dashed" : "")
      }
    >
      <BaseEdge id={id} path={path} />
      <path
        d="M -9 -3 L -3 0 L -9 3 Z"
        transform={"translate(" + a + " " + b + ") rotate(" + rot + ")"}
        fill="currentColor"
      />
      {caption && (
        <g transform={"translate(" + lx + " " + ly + ")"}>
          <rect
            x={-(caption.length * 3.45 + 5)}
            y={-9}
            width={caption.length * 6.9 + 10}
            height="18"
            fill="var(--canvas)"
          />
          <text textAnchor="middle" y={3.5}>
            {caption}
          </text>
        </g>
      )}
      {add && (
        <foreignObject x={lx - 12} y={ly - 12} width={24} height={24}>
          <button
            className="plus"
            title="Insert condition"
            aria-label="Insert condition"
            onClick={add}
          >
            <Plus size={13} />
          </button>
        </foreignObject>
      )}
    </g>
  );
}
const nodeTypes = {
    card: ({ data }: NodeProps) => <Card data={data as Tile} />,
  },
  edgeTypes = { wire: Path };
function Graph(
  p: Props & { positions: React.RefObject<Record<string, Viewport>> },
) {
  const { spec: s, run, events, chosen, child } = p,
    flow = useReactFlow();
  const chain = ordered(s.child.nodes),
    review = s.child.nodes.find((n) => n.op === "review")!,
    stop = s.child.nodes.find((n) => n.op === "stop")!;
  const all = child
    ? [
        ...chain,
        review,
        ...(chain.some((n) => n.fail === stop.id) ? [stop] : []),
      ]
    : [];
  const completed = events.slice(0, p.cursor),
    current = completed.at(-1)?.step;
  const tiles: Tile[] = [],
    coords: { x: number; y: number }[] = [];
  const space = child ? "inside" : "parent";
  const [zoom, setZoom] = useState(100);
  const fit = () =>
    flow.fitView({ padding: 0.11, maxZoom: 1.12, minZoom: 0.3 });
  useEffect(() => {
    if (!p.positions.current[space]) {
      const t = setTimeout(fit, 80);
      return () => clearTimeout(t);
    }
  }, [all.length]);
  function add(n: NodeSpec | undefined, x: number, y: number, i: number) {
    const kind = n?.op ?? "root",
      id = n?.id ?? "root";
    const item = completed.findLast((e) => e.step === id);
    const state = !run
      ? "Idle"
      : run.status === "running" && (!n || current === id)
        ? "Running"
        : !n
          ? run.status
          : kind === "read" &&
              run.status !== "complete" &&
              p.cursor === events.length
            ? run.status
            : item
              ? kind === "review" && item.count
                ? "Review"
                : "Done"
              : "Idle";
    const chips = {
      root: [
        s.source === "csv" ? "CSV" : "Companies House",
        s.market.codes.length +
          (s.market.codes.length === 1 ? " industry" : " industries"),
      ],
      market: [
        s.market.region || "United Kingdom",
        s.market.codes.length +
          (s.market.codes.length === 1 ? " sector" : " sectors"),
      ],
      read: [
        s.source === "csv" ? "CSV import" : "Companies House",
        s.source === "csv" ? "200 / batch" : "100 / page",
      ],
      match: ["GB register", "Exact ID"],
      check: [
        "Source date",
        s.market.status === "any" ? "All statuses" : s.market.status,
      ],
      filter: [
        n?.mode === "all" ? "Match all" : "Match any",
        (n?.rules?.length ?? 0) + (n?.rules?.length === 1 ? " rule" : " rules"),
      ],
      review: ["Manual check"],
      save: ["Local list", "Deduplicate"],
      stop: [],
    }[kind];
    const checked = completed.reduce(
      (count, e) => (e.step === id ? count + e.count : count),
      0,
    );
    const footer =
      kind === "root"
        ? "Open workflow"
        : kind === "save"
          ? s.destination +
            (run && p.cursor === events.length
              ? " · " + total(run)
              : item
                ? " · " + checked + " rows"
                : "")
          : kind === "review" && item
            ? checked + " sent to review"
            : item
              ? checked + " rows processed"
              : output[kind];
    const activate = () => p.select(id);
    const more =
      kind === "root"
        ? p.open
        : run && ["review", "save"].includes(kind)
          ? () => {
              activate();
              p.results();
            }
          : activate;
    tiles.push({
      id,
      kind,
      n: i + 1,
      title: n?.name ?? "Discover companies",
      chips,
      footer,
      state: state.charAt(0).toUpperCase() + state.slice(1),
      selected: chosen === id,
      ports: new Set(),
      activate,
      more,
    });
    coords.push({ x, y });
  }
  if (child) {
    chain.forEach((n, i) =>
      add(n, i < 3 ? i * 324 : (5 - i) * 324, i < 3 ? 0 : 280, i),
    );
    add(review, (5 - chain.length) * 324, 280, chain.length);
    if (chain.some((n) => n.fail === stop.id))
      add(
        stop,
        coords[chain.findIndex((n) => n.fail === stop.id)].x + 43,
        536,
        chain.length + 1,
      );
  } else add(undefined, 0, 0, 0);
  const edges = [];
  for (const [i, n] of all.entries()) {
    for (const [link, dest] of [
      ["next", n.next],
      ["unknown", n.unknown],
      ["fail", n.fail],
    ] as const) {
      if (!dest) continue;
      const j = tiles.findIndex((t) => t.id === dest);
      let route = "line",
        start = "right",
        end = "left",
        caption = ["Market", "Records", "Exact ID", "Pass"][i] ?? "Pass";
      if (link === "next") {
        if (i === 2) {
          start = "bottom";
          end = "top";
        }
        if (i >= 3) {
          start = "left";
          end = "right";
        }
      } else if (dest === review.id) {
        if (link === "fail" && n.unknown === dest) continue;
        route = i === 2 ? "review" : "branch";
        start = i === 2 ? "bottom" : "top";
        end = "top";
        caption = i === 2 ? "Needs review" : "";
      } else {
        route = coords[i].x + 43 === coords[j].x ? "stop" : "side";
        start = "bottom";
        end = "top";
        caption = route === "stop" ? "Outside" : "";
      }
      tiles[i].ports.add("s" + start);
      tiles[j].ports.add("t" + end);
      const insert =
        link === "next" && i >= 3 && !p.locked
          ? () => p.insert(n.id)
          : undefined;
      edges.push({
        id: n.id + "-" + dest,
        source: n.id,
        target: dest,
        sourceHandle: "s" + start,
        targetHandle: "t" + end,
        type: "wire",
        data: {
          route,
          caption: insert ? "" : caption,
          active: !!completed.find(
            (e) => e.step === dest && (e.from?.[n.id] ?? 0) > 0,
          ),
          add: insert,
        },
      });
    }
  }
  return (
    <>
      <div className="graph">
        <ReactFlow
          nodes={tiles.map((t, i) => ({
            id: t.id,
            data: { ...t },
            position: coords[i],
            type: "card",
            draggable: false,
            focusable: false,
          }))}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={0.25}
          maxZoom={1.8}
          defaultViewport={p.positions.current[space]}
          fitView={!p.positions.current[space]}
          fitViewOptions={{ padding: 0.11, maxZoom: 1.12 }}
          onMoveEnd={(_, v) => {
            p.positions.current[space] = v;
            setZoom(Math.round(v.zoom * 100));
          }}
          elementsSelectable={false}
          nodesConnectable={false}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={19}
            size={1.45}
            color="var(--dots)"
          />
        </ReactFlow>
        <div className="zoom group">
          <button aria-label="Zoom out" onClick={() => flow.zoomOut()}>
            <Minus />
          </button>
          <span className="mono">{zoom}%</span>
          <button aria-label="Zoom in" onClick={() => flow.zoomIn()}>
            <Plus />
          </button>
          <button aria-label="Fit diagram" onClick={fit}>
            <Maximize />
          </button>
        </div>
      </div>
      <div className="mobileflow">
        {tiles.map((t) => (
          <Card key={t.id} data={{ ...t, ports: new Set() }} />
        ))}
      </div>
    </>
  );
}
export function Canvas(p: Props) {
  const positions = useRef<Record<string, Viewport>>({});
  return (
    <ReactFlowProvider key={String(p.child)}>
      <Graph {...p} positions={positions} />
    </ReactFlowProvider>
  );
}
