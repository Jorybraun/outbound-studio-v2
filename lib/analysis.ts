import type { Row, Result } from "./contract";
import { accepted } from "./core/decide";

export type Slice = {
  view: "matches" | "rows" | "list" | "review";
  term: string;
  sector: string;
  decision: string;
};
type Snapshot = Pick<Result, "members" | "rows">;

// A match may have more than one qualifying observation. Preserve the actual
// row used to support a sector selection, never synthesize a composite source.
function bySector(rows: Row[], code: string) {
  const hits = new Map<string, Row>();
  for (const r of rows) {
    if (
      (accepted(r) || r.decision === "duplicate") &&
      r.data.industry_code.split(";").includes(code) &&
      !hits.has(r.key)
    )
      hits.set(r.key, r);
  }
  return hits;
}
export function select(data: Snapshot, scope: Slice) {
  const eligible =
    scope.view === "matches" && scope.sector
      ? bySector(data.rows, scope.sector)
      : undefined;
  const set =
    scope.view === "list"
      ? data.members
      : scope.view === "matches"
        ? data.rows.filter(accepted)
        : scope.view === "review"
          ? data.rows.filter((r) => r.decision === "review" && !r.resolution)
          : data.rows;
  const visible = set.filter(
    (r) =>
      (!scope.sector ||
        (eligible
          ? eligible.has(r.key)
          : r.data.industry_code.split(";").includes(scope.sector))) &&
      (!scope.decision || r.decision === scope.decision) &&
      [
        r.data.company_name,
        r.data.registration_number,
        r.data.source_ref,
        r.data.region,
      ]
        .join(" ")
        .toLowerCase()
        .includes(scope.term.trim().toLowerCase()),
  );
  return eligible ? visible.map((r) => eligible.get(r.key)!) : visible;
}
export function compare(a: Row[], b: Row[]) {
  const left = new Map(a.filter(accepted).map((r) => [r.key, r])),
    right = new Map(b.filter(accepted).map((r) => [r.key, r]));
  return {
    entered: Array.from(right.values()).filter((r) => !left.has(r.key)),
    left: Array.from(left.values()).filter((r) => !right.has(r.key)),
    retained: Array.from(right.values()).filter((r) => left.has(r.key)),
  };
}
export function metrics(data: Result, scope: Slice) {
  const rows = select(data, scope),
    groups = new Map<string, Set<string>>();
  const keys = new Set(
    rows
      .filter((r) => scope.view === "matches" || accepted(r))
      .map((r) => r.key),
  );
  const observations = scope.view === "matches" ? data.rows : rows;
  for (const row of observations) {
    if (
      !keys.has(row.key) ||
      (!accepted(row) &&
        !(scope.view === "matches" && row.decision === "duplicate"))
    )
      continue;
    for (const c of row.data.industry_code.split(";")) {
      if (scope.sector && scope.sector !== c) continue;
      if (scope.view !== "list" && !data.run.spec.market.codes.includes(c))
        continue;
      if (!groups.has(c)) groups.set(c, new Set());
      groups.get(c)!.add(row.key);
    }
  }
  return {
    run: data.run.id,
    total: keys.size,
    review: rows.filter((r) => r.decision === "review" && !r.resolution).length,
    groups: Array.from(groups, ([code, set]) => ({ code, ids: [...set] })).sort(
      (a, b) => b.ids.length - a.ids.length,
    ),
  };
}

export function audit({ rows, run }: Pick<Result, "rows" | "run">) {
  const matches = rows.filter(accepted);
  const ids = new Set(matches.map((r) => r.key).filter(Boolean));
  const accounted = rows.filter(
    (r, i) =>
      r.row === i + 1 &&
      r.run === run.id &&
      !!r.reason &&
      Object.hasOwn(run.counts, r.decision),
  ).length;
  const partitions = Object.entries(run.counts).every(
    ([decision, n]) => rows.filter((r) => r.decision === decision).length === n,
  );
  const evidence = matches.filter(
    (r) =>
      r.data.source_ref &&
      r.reason &&
      Number.isFinite(Date.parse(r.data.observed_at)),
  ).length;
  const missing = run.coverage.filter(
    (c) => c.state !== "complete" || c.total !== c.count,
  );
  return {
    accounted,
    processed: run.processed,
    distinct: ids.size,
    matched: matches.length,
    evidence,
    reconciled:
      partitions &&
      accounted === run.processed &&
      rows.length === accounted &&
      ids.size === matches.length &&
      evidence === matches.length &&
      run.coverage.reduce((n, c) => n + c.count, 0) === run.processed,
    sourceComplete: missing.length === 0 && run.status === "complete",
  };
}

// A single-sector proposal is a subset of an already observed market.
// Use every qualifying observation, including repeated identities. This
// estimates membership on fixed input, never future registry search results.
export function narrow(data: Result, code: string) {
  const { run, rows } = data,
    { spec } = run;
  if (
    run.status !== "complete" ||
    spec.source !== "csv" ||
    run.source.startsWith("Correction · #") ||
    spec.market.codes.length < 2 ||
    !spec.market.codes.includes(code)
  )
    throw Error(
      "Choose one of the industries in a completed multi-industry CSV run.",
    );
  const support = bySector(rows, code);
  const matches = rows.filter(accepted);
  const retained = matches.filter((r) => support.has(r.key));
  const excluded = matches.filter((r) => !support.has(r.key));
  return {
    id: run.id,
    code,
    before: matches.length,
    after: retained.length,
    excluded,
    retained,
    draft: { ...spec, market: { ...spec.market, codes: [code] } },
  };
}
