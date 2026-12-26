import { z } from "zod";
import catalogue from "./sic.json";
import type { Spec, NodeSpec, Rule } from "./contract";
export const sic: Record<string, string> = catalogue;
const text = z.string().trim().min(1).max(80);
const id = text.regex(/^[a-zA-Z][A-Za-z0-9_-]{0,63}$/);
const rule = z.strictObject({
  field: z.enum([
    "company_name",
    "registration_number",
    "region",
    "industry_code",
    "status",
    "jurisdiction",
  ]),
  op: z.enum(["is", "in", "contains", "present", "gt", "lt"]),
  value: z.string().max(250),
});
const node = z.strictObject({
  id,
  op: z.enum([
    "market",
    "read",
    "match",
    "check",
    "filter",
    "save",
    "review",
    "stop",
  ]),
  name: text,
  notes: z.string().max(1200),
  next: id.optional(),
  fail: id.optional(),
  unknown: id.optional(),
  mode: z.enum(["all", "any"]).optional(),
  rules: z.array(rule).min(1).max(8).optional(),
});
const version = z.int().nonnegative();
export const schema = z.strictObject({
  schemaVersion: z.literal(1),
  id,
  name: text,
  revision: version,
  source: z.enum(["csv", "registry"]),
  destination: text,
  market: z.strictObject({
    jurisdiction: z.literal("GB"),
    region: z.string().trim().max(80),
    status: z.enum(["active", "dissolved", "liquidation", "any"]),
    codes: z
      .array(z.enum(Object.keys(sic)))
      .min(1)
      .max(40),
  }),
  child: z.strictObject({
    id,
    revision: version,
    nodes: z.array(node).min(7).max(16),
  }),
  limits: z.strictObject({ attempts: z.literal(3), paidCalls: z.literal(0) }),
  tools: z.array(text).length(3),
});
export function grants(source: Spec["source"]) {
  return [
    source === "csv" ? "csv.read" : "registry.search",
    "companies.preview",
    "companies.commitReviewed",
  ];
}
export function starter(): Spec {
  const nodes: NodeSpec[] = [
    {
      id: "market",
      op: "market",
      name: "Define market",
      notes:
        "Select registered companies by their UK industry code, status and region.",
      next: "read",
    },
    {
      id: "read",
      op: "read",
      name: "Read source",
      notes:
        "Keep each original observation, including repeated company numbers.",
      next: "match",
    },
    {
      id: "match",
      op: "match",
      name: "Match identities",
      notes:
        "Match by jurisdiction and exact registration number. Never merge by name.",
      next: "check",
      unknown: "review",
    },
    {
      id: "check",
      op: "check",
      name: "Check evidence",
      notes: "Require a dated source and all selected market conditions.",
      next: "save",
      unknown: "review",
      fail: "stop",
    },
    {
      id: "save",
      op: "save",
      name: "Save companies",
      notes:
        "Save each distinct account with its evidence to the selected list.",
    },
    {
      id: "review",
      op: "review",
      name: "Review records",
      notes:
        "Hold or correct an ambiguous row without changing its original evidence.",
    },
    {
      id: "stop",
      op: "stop",
      name: "Out of scope",
      notes: "Keep the reason for exclusion in this run.",
    },
  ];
  return {
    schemaVersion: 1,
    id: "discovery",
    revision: 0,
    name: "UK company discovery",
    source: "csv",
    market: {
      jurisdiction: "GB",
      region: "",
      status: "active",
      codes: ["64191", "05101"],
    },
    destination: "All leads",
    child: { id: "discovery_steps", revision: 0, nodes },
    tools: grants("csv"),
    limits: { attempts: 3, paidCalls: 0 },
  };
}
export function ordered(nodes: NodeSpec[]) {
  const seen = new Set<string>(),
    chain: NodeSpec[] = [];
  let item = nodes.find((n) => n.op === "market");
  while (item) {
    if (seen.has(item.id)) throw Error("A circular route cannot be run.");
    seen.add(item.id);
    chain.push(item);
    const next: string | undefined = item.next;
    item = nodes.find((n) => n.id === next);
  }
  return chain;
}
export function validate(input: unknown): Spec {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const key = parsed.error.issues[0].path.join(".");
    throw Error(
      "Check " +
        (key || "workflow format") +
        ". Supply a valid v1 definition with a market and destination.",
    );
  }
  const spec: Spec = parsed.data;
  if (new Set(spec.market.codes).size !== spec.market.codes.length)
    throw Error("Remove the repeated industry code.");
  if (JSON.stringify(spec.tools) !== JSON.stringify(grants(spec.source)))
    throw Error("The selected tools do not match the approved source.");
  const nodes = spec.child.nodes,
    op = (s?: string) => nodes.find((n) => n.id === s)?.op;
  if (nodes.some((n) => n.id === "root"))
    throw Error("Reserve root for the parent workflow.");
  if (new Set(nodes.map((n) => n.id)).size !== nodes.length)
    throw Error("Duplicate step ID.");
  const chain = ordered(nodes);
  if (
    !/^market,read,match,check,(filter,)*save$/.test(
      chain.map((n) => n.op).join(","),
    ) ||
    chain.length !== nodes.length - 2 ||
    !nodes.some((n) => n.op === "stop") ||
    !nodes.some((n) => n.op === "review")
  )
    throw Error(
      "Missing, incompatible or unreachable step. Check the source, match, checks and exits.",
    );
  for (const n of nodes) {
    const gate = n.op === "check" || n.op === "filter";
    if (
      gate || n.op === "match"
        ? op(n.unknown) !== "review"
        : n.unknown !== undefined
    )
      throw Error("Check the unknown exit on " + n.name);
    if (
      gate
        ? !["review", "stop"].includes(op(n.fail) || "")
        : n.fail !== undefined
    )
      throw Error("Check the fail exit on " + n.name);
    if (["stop", "review", "save"].includes(n.op) && n.next)
      throw Error("A terminal step cannot reconnect.");
    if (
      n.op === "filter"
        ? !n.rules?.length ||
          !n.mode ||
          n.rules.some(
            (r) =>
              r.op !== "present" &&
              (!r.value.trim() ||
                (["lt", "gt"].includes(r.op) &&
                  !Number.isFinite(Number(r.value)))),
          )
        : !!(n.mode || n.rules)
    )
      throw Error("Check conditions in " + n.name);
  }
  return spec;
}
export const defaultRule = (): Rule => ({
  field: "region",
  op: "contains",
  value: "London",
});
export function rewire(spec: Spec, chain: NodeSpec[]): Spec {
  const nodes = chain
    .map((n, i) => ({ ...n, next: chain[i + 1]?.id }))
    .concat([]) as NodeSpec[];
  return {
    ...spec,
    child: {
      ...spec.child,
      nodes: [
        ...nodes,
        ...spec.child.nodes.filter((n) => n.op === "stop" || n.op === "review"),
      ],
    },
  };
}
export function insertFilter(spec: Spec, after: string) {
  const chain = ordered(spec.child.nodes);
  const step: NodeSpec = {
    id: "segment_" + crypto.randomUUID().slice(0, 8),
    op: "filter",
    name: "Filter segment",
    mode: "all",
    notes: "Check the segment against this observation.",
    rules: [defaultRule()],
    fail: spec.child.nodes.find((n) => n.op === "stop")!.id,
    unknown: spec.child.nodes.find((n) => n.op === "review")!.id,
  };
  const index = chain.findIndex((n) => n.id === after);
  chain.splice(
    index >= 3 && index < chain.length - 1 ? index + 1 : chain.length - 1,
    0,
    step,
  );
  return { spec: rewire(spec, chain), id: step.id };
}
