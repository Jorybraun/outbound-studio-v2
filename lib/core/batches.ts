import type { RecordData, Row, Run, Spec, Coverage, Page } from "../contract";
import type { Ledger, Task } from "./ledger";
import { accepted, evaluator, example, counters } from "./decide";
import { ordered } from "../graph";
import { z } from "zod";
export type Entry = { raw: Record<string, string>; data: RecordData };
export const CSV_LIMIT = 200,
  REGISTRY_LIMIT = 100,
  PREVIEW_LIMIT = 25,
  CAP = 1000;
const pageSchema = z.strictObject({
  total: z.int().nonnegative(),
  rows: z.array(
    z.strictObject({
      company_name: z.string(),
      registration_number: z.string(),
      status: z.string(),
      region: z.string().optional(),
      jurisdiction: z.string(),
      source_ref: z.string(),
      observed_at: z.string(),
      industry_code: z.string(),
    }),
  ),
});
export function validatePage(page: Page, limit: number, offset: number) {
  const parsed = pageSchema.safeParse(page);
  if (
    !parsed.success ||
    page.rows.length > limit ||
    page.rows.some((d) => example(d.source_ref))
  ) {
    throw Object.assign(
      Error("Unexpected registry response. Check the source mapping."),
      { retryable: false },
    );
  }
  if (
    (!page.rows.length && offset < page.total) ||
    (page.rows.length && offset + page.rows.length > page.total)
  ) {
    throw Error("The registry page disagrees with its result count.");
  }
  return page.rows.map((d) => ({ data: d, raw: { ...d } }));
}
export const coverage = (spec: Spec): Coverage[] =>
  spec.market.codes.map((code) => ({
    label: code,
    count: 0,
    total: null,
    state: "queued",
  }));
export function sample(db: Ledger, spec: Spec, items: Entry[]) {
  const seen = new Map<string, Row>();
  const ev = evaluator(spec, {
    prior: (key) => db.prior(spec.destination, key),
    duplicate: (key) => seen.get(key),
  });
  const counts = counters();
  const rows = items.slice(0, PREVIEW_LIMIT).map(({ data, raw }, i) => {
    const row = ev(0, i + 1, data, raw);
    if (accepted(row)) seen.set(row.key, row);
    counts[row.decision]++;
    return row;
  });
  return { counts, rows };
}
export function saveBatch(
  db: Ledger,
  run: Run,
  entries: Entry[],
  src: string,
  readMs: number,
) {
  const { spec, id } = run;
  const ev = evaluator(spec, {
    prior: (key) => db.prior(spec.destination, key),
    duplicate: (key) => db.duplicate(id, key),
  });
  const visits = new Map<string, number>();
  const incoming = new Map<string, Map<string, number>>();
  const start = Date.now();
  const changes = counters();
  for (const { data, raw } of entries) {
    const row = ev(id, run.processed + 1, data, raw);
    db.record(spec.destination, row);
    run.processed++;
    run.counts[row.decision]++;
    changes[row.decision]++;
    row.path.forEach((key, index) => {
      visits.set(key, (visits.get(key) ?? 0) + 1);
      if (index === 0) return;
      const previous = row.path[index - 1];
      const counts = incoming.get(key) ?? new Map<string, number>();
      counts.set(previous, (counts.get(previous) ?? 0) + 1);
      incoming.set(key, counts);
    });
  }
  const elapsed = Date.now() - start;
  const messages = {
    read: src,
    market:
      "Market · " + spec.market.codes.join(", ") + " · " + spec.market.status,
    match: "Checked registration numbers and jurisdiction.",
    check: "Checked status, SIC, date, reference and registration region.",
    filter: "Applied segment conditions.",
    save:
      changes.new +
      " new, " +
      changes.updated +
      " updated, " +
      changes.unchanged +
      " unchanged, " +
      changes.duplicate +
      " repeated → " +
      spec.destination,
    review: "Held for review. Open the source rows to inspect.",
    stop: "Excluded by the selected conditions.",
  };
  const chain = ordered(spec.child.nodes);
  for (const n of [
    ...chain,
    ...spec.child.nodes.filter((x) => x.op === "review" || x.op === "stop"),
  ]) {
    const count = visits.get(n.id) ?? 0;
    if (count || n.op === "read" || n.op === "market" || n.op === "save") {
      db.event(
        id,
        n.id,
        messages[n.op],
        count,
        n.op === "read" ? readMs : n.op === "save" ? elapsed : undefined,
        Object.fromEntries(incoming.get(n.id) ?? []),
      );
    }
  }
}
export function complete(task: Task) {
  const r = task.run;
  const remaining = r.coverage.some((s) =>
    ["queued", "retrying", "partial"].includes(s.state),
  );
  if (remaining) {
    r.status = task.once ? "paused" : "running";
    return;
  }
  const failed = r.coverage.filter((s) => s.state === "failed");
  const limited = r.coverage.some((s) => s.state === "limited");
  r.status =
    failed.length === r.coverage.length
      ? "failed"
      : failed.length || limited
        ? "partial"
        : "complete";
  if (failed.length)
    r.error =
      "Source incomplete. Retry failed sectors to resume from saved pages.";
  else if (limited)
    r.error =
      "Registry limit reached. Only the first " +
      CAP +
      " rows per industry were examined.";
  else delete r.error;
}
