// Evaluate the same program for previews and committed batches. The ledger is
// supplied explicitly so sample classification cannot cause a database write.
import { z } from "zod";
import type {
  Decision,
  NodeSpec,
  RecordData,
  Row,
  Rule,
  Spec,
} from "../contract";
import { sic } from "../graph";
const time = z.iso.datetime({ offset: true });
export const counters = (): Record<Decision, number> => ({
  new: 0,
  updated: 0,
  unchanged: 0,
  duplicate: 0,
  outside: 0,
  review: 0,
});
export const accepted = (r: Row) =>
  ["new", "updated", "unchanged"].includes(r.decision);
export const example = (ref: string) => /^example:/i.test(ref.trim());
const terms = (v: string) =>
  v
    .toLowerCase()
    .split(/[;,]/)
    .map((x) => x.trim())
    .filter(Boolean);
export const normalize = (d: RecordData): RecordData => ({
  company_name: d.company_name.trim(),
  registration_number: d.registration_number.toUpperCase().trim(),
  status: d.status.trim().toLowerCase(),
  jurisdiction: d.jurisdiction.trim().toUpperCase(),
  industry_code: Array.from(new Set(terms(d.industry_code)))
    .sort()
    .join(";"),
  region: (d.region ?? "").trim(),
  source_ref: d.source_ref.trim(),
  observed_at: d.observed_at.trim(),
});
const identity = /^(?:\d{8}|[A-Z]{2}\d{6}|[A-Z]\d{7})$/;
const facts = (d: RecordData) =>
  JSON.stringify([d.company_name, d.region, d.status, d.industry_code]);
function test(r: Rule, d: RecordData): boolean | null {
  const value = d[r.field]?.toLowerCase().trim();
  if (!value) return null;
  const values = r.field === "industry_code" ? terms(value) : [value];
  const operand = r.value.toLowerCase().trim();
  switch (r.op) {
    case "present":
      return true;
    case "is":
      return values.includes(operand);
    case "in":
      return values.some((v) => terms(operand).includes(v));
    case "contains":
      return value.includes(operand);
    case "gt":
    case "lt": {
      const a = Number(value),
        b = Number(operand);
      return Number.isFinite(a) && Number.isFinite(b)
        ? r.op === "gt"
          ? a > b
          : a < b
        : null;
    }
  }
}
function condition(node: NodeSpec, d: RecordData) {
  const checks = (node.rules ?? []).map((r) => test(r, d));
  if (node.mode === "any")
    return checks.includes(true) ? true : checks.includes(null) ? null : false;
  return checks.includes(false) ? false : checks.includes(null) ? null : true;
}
function evidence(d: RecordData, m: Spec["market"]): [boolean | null, string] {
  if (!d.company_name || !d.status || !d.source_ref)
    return [null, "Missing company name, status or source reference."];
  if (
    !time.safeParse(d.observed_at).success ||
    !Number.isFinite(Date.parse(d.observed_at)) ||
    Date.parse(d.observed_at) > Date.now()
  )
    return [
      null,
      "Observation time is missing, invalid or in the future. Include a UTC offset.",
    ];
  if (
    !d.industry_code ||
    !terms(d.industry_code).every((s) => Object.hasOwn(sic, s))
  )
    return [null, "Use a recognized five-digit UK SIC code."];
  if (d.jurisdiction !== m.jurisdiction)
    return [false, "Registration jurisdiction outside the selected market."];
  if (m.status !== "any" && d.status !== m.status)
    return [false, "Status " + d.status + " does not match " + m.status + "."];
  if (m.region && !d.region) return [null, "Registration region is unknown."];
  if (m.region && !d.region?.toLowerCase().includes(m.region.toLowerCase()))
    return [false, "Registration region does not contain " + m.region + "."];
  const matched = terms(d.industry_code).filter((c) => m.codes.includes(c));
  if (!matched.length)
    return [false, "SIC " + d.industry_code + " is outside this market."];
  return [
    true,
    "GB registration · " +
      d.status +
      " · SIC " +
      matched.join(", ") +
      (m.region ? " · " + m.region : ""),
  ];
}

type Ledger = {
  prior: (key: string) => Row | undefined;
  duplicate: (key: string) => Row | undefined;
};
export function evaluator(spec: Spec, ledger: Ledger) {
  const nodes = new Map(spec.child.nodes.map((n) => [n.id, n]));
  const start = spec.child.nodes.find((n) => n.op === "market")!.id;
  return (
    run: number,
    row: number,
    record: RecordData,
    raw: Record<string, string>,
  ): Row => {
    const d = normalize(record);
    const path: string[] = [];
    let previous: Row | undefined;
    let next: string | undefined = start,
      reason = "";
    const key =
      d.jurisdiction && identity.test(d.registration_number)
        ? (example(d.source_ref) ? "example:" : "") +
          d.jurisdiction +
          ":" +
          d.registration_number
        : "";
    const result = (decision: Decision, description: string): Row => ({
      run,
      row,
      data: d,
      raw,
      key,
      decision,
      reason: description,
      path,
    });
    while (next && path.length < nodes.size) {
      const n: NodeSpec | undefined = nodes.get(next);
      if (!n) break;
      path.push(n.id);
      next = n.next;
      switch (n.op) {
        case "market":
        case "read":
          break;
        case "match":
          if (!key) {
            reason =
              "Check the registration number and jurisdiction. Names alone cannot identify a company.";
            next = n.unknown;
          }
          break;
        case "check": {
          const [passed, why] = evidence(d, spec.market);
          reason = why;
          if (passed !== true) next = passed === null ? n.unknown : n.fail;
          else {
            previous = ledger.prior(key);
            if (
              previous &&
              Date.parse(previous.data.observed_at) > Date.parse(d.observed_at)
            ) {
              reason =
                "An older observation needs review before replacing newer evidence.";
              next = n.unknown;
            }
          }
          break;
        }
        case "filter": {
          const passed = condition(n, d);
          if (passed === null) {
            reason = n.name + " · missing or incomparable field.";
            next = n.unknown;
          } else if (!passed) {
            reason = n.name + " · condition failed.";
            next = n.fail;
          } else reason += " · " + n.name + " passed";
          break;
        }
        case "review":
          return result("review", reason || "Review requested.");
        case "stop":
          return result("outside", reason || "Stopped by the selected rule.");
        case "save": {
          if (!key || evidence(d, spec.market)[0] !== true)
            throw Error(
              "Unsafe save route. Restore identity and evidence checks.",
            );
          const twin = ledger.duplicate(key);
          if (twin)
            return result(
              "duplicate",
              "Already counted on row " + twin.row + ". " + reason,
            );
          const changed = previous && facts(d) !== facts(previous.data);
          return {
            ...result(
              !previous ? "new" : changed ? "updated" : "unchanged",
              reason,
            ),
            before: previous?.data,
            firstSeen: previous?.firstSeen ?? d.observed_at,
          };
        }
      }
    }
    throw Error("The workflow has no valid exit.");
  };
}
