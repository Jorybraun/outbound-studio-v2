import { it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Engine } from "../lib/core";
import { narrow, audit, select, metrics, type Slice } from "../lib/analysis";
import { analyze } from "../lib/analyst";
import { connector } from "../lib/registry";
import { starter, validate } from "../lib/graph";
const csv = readFileSync("public/example.csv", "utf8");
const scope: Slice = { view: "matches", sector: "", term: "", decision: "" };
const start = async (input = csv) => {
  const e = new Engine(":memory:", async () => {
    throw Error("No external requests");
  });
  const job = e.start(starter(), { csv: input }, false, "one");
  await e.tick(job.id);
  return e;
};
async function receipt(raw = csv) {
  const engine = await start(raw);
  try {
    return engine.result(1);
  } finally {
    engine.close();
  }
}
afterEach(() => vi.unstubAllEnvs());
it("reconciles the public example against fixed independent IDs and actual incoming edges", async () => {
  const data = await receipt();
  expect(audit(data)).toMatchObject({
    matched: 6,
    distinct: 6,
    evidence: 6,
    processed: 10,
    accounted: 10,
    sourceComplete: true,
    reconciled: true,
  });
  expect(data.events.find((e) => e.step === "review")?.from).toEqual({
    match: 2,
  });
  expect(data.events.find((e) => e.step === "stop")?.from).toEqual({
    check: 1,
  });
  const ids = (code: string) =>
    select(data, { ...scope, sector: code })
      .map((r) => r.data.registration_number)
      .sort();
  expect(ids("64191")).toEqual(["00120001", "00120003", "00120007"]);
  expect(ids("05101")).toEqual(["00120006", "00120008", "SC210002"]);
  data.rows.pop();
  expect(audit(data).reconciled).toBe(false);
});
it("includes a company in both sector drill-downs while counting it once", async () => {
  const d = await receipt(
    csv.replace(
      "00120001,64191,active,example:bank-1b",
      "00120001,05101,active,example:bank-1b",
    ),
  );
  const chart = metrics(d, scope);
  expect(chart.total).toBe(6);
  expect(chart.groups.map((g) => g.ids.length)).toEqual([4, 3]);
  for (const group of chart.groups) {
    const chosen = select(d, { ...scope, sector: group.code });
    expect(new Set(chosen.map((r) => r.key))).toEqual(new Set(group.ids));
    expect(chosen.every((r) => r.data.industry_code === group.code)).toBe(true);
  }
});
it("old evidence cannot overwrite the latest date and reviews retain original dispositions", async () => {
  const e = await start();
  try {
    const next = e.start(
      e.result(1).run.spec,
      { csv: csv.replaceAll("2026-01", "2025-11") },
      false,
      "two",
    );
    await e.tick(next.id);
    expect(
      e
        .result(next.id)
        .members.every((m) => m.data.observed_at.startsWith("2026")),
    ).toBe(true);
    expect(e.result(next.id).rows[0].decision).toBe("review");
    e.resolve(1, 9, "Hold for verification");
    expect(
      select(e.result(1), { ...scope, view: "review" }).map((r) => r.row),
    ).toEqual([10]);
    expect(e.result(1).run.counts.review).toBe(2);
  } finally {
    e.close();
  }
});
it("rejects unknown industries, cycles, blocked tools and unapproved spend before executing a definition", async () => {
  const d = starter();
  expect(validate(JSON.parse(JSON.stringify(d)))).toEqual(d);
  expect(() =>
    validate({ ...d, tools: ["csv.read", "companies.preview", "email.send"] }),
  ).toThrow(/tools/);
  expect(() =>
    validate({ ...d, limits: { ...d.limits, paidCalls: 1 } }),
  ).toThrow();
  d.child.nodes[1].next = d.child.nodes[0].id;
  expect(() => validate(d)).toThrow(/circular/);
  const actual = await receipt(csv.replace("00120003,64191", "00120003,00000"));
  expect(actual.rows[2].decision).toBe("review");
});
it("registry adapter scopes the query, maps a frozen response and rejects changed schemas and disconnected reads", async () => {
  const m = starter().market;
  const read = vi.fn(async (url: RequestInfo | URL) => {
    const query = new URL(String(url)).searchParams;
    expect(query.get("sic_codes")).toBe("64191");
    expect(query.get("start_index")).toBe("100");
    return Response.json({
      hits: 101,
      items: [
        {
          company_number: "00001234",
          company_name: "Fictional account",
          company_status: "active",
          sic_codes: ["64191"],
        },
      ],
    });
  });
  await expect(
    connector(() => undefined, read)(m, "64191", 100, 100),
  ).rejects.toThrow(/disconnected/);
  const fn = connector(() => "fixture", read);
  await expect(fn(m, "62012", 0, 100)).rejects.toThrow(/scope/);
  expect(read).not.toHaveBeenCalled();
  const page = await fn(m, "64191", 100, 100);
  expect(page.rows[0].registration_number).toBe("00001234");
  expect(page.rows[0].source_ref).toContain("00001234");
  await expect(
    connector(
      () => "fixture",
      async () => Response.json({ items: [] }),
    )(m, "64191", 0, 100),
  ).rejects.toThrow(/schema/);
});
it("scripted analyst validates permission, limits context and rejects unsupported answers", async () => {
  const result = await receipt();
  for (const name of [
    "OUTBOUND_EVE_TOKEN",
    "OUTBOUND_EVE_ALLOW",
    "OUTBOUND_EVE_MODEL",
    "OUTBOUND_EVE_WORKSPACE",
  ])
    vi.stubEnv(name, undefined);
  const choose = vi.fn(async (_context: string) => ({
    view: "sectors",
    sector: "64191",
    record: "",
  }));
  const ask = (approved = true, where = "Sandbox") =>
    analyze(where, result, scope, "Banks only", approved, choose);
  await expect(ask()).rejects.toThrow(/authorized/);
  vi.stubEnv("OUTBOUND_EVE_TOKEN", "x".repeat(40));
  vi.stubEnv("OUTBOUND_EVE_ALLOW", "one-turn-per-confirmation");
  vi.stubEnv("OUTBOUND_EVE_WORKSPACE", "Sandbox");
  vi.stubEnv("OUTBOUND_EVE_MODEL", "test/fixture");
  await expect(ask(false)).rejects.toThrow(/confirmation/);
  await expect(ask(true, "Other")).rejects.toThrow(/authorized/);
  expect(choose).not.toHaveBeenCalled();
  expect((await ask()).chart?.total).toBe(3);
  expect(Object.keys(JSON.parse(choose.mock.calls[0][0])).sort()).toEqual([
    "options",
    "question",
  ]);
  expect(choose.mock.calls[0][0]).not.toMatch(/00120001|Harbour|example:/);
  choose.mockResolvedValueOnce({
    view: "sectors",
    sector: "62012",
    record: "",
  });
  await expect(ask()).rejects.toThrow(/outside/);
  choose.mockResolvedValueOnce({ view: "narrow", sector: "05101", record: "" });
  expect((await ask()).proposal).toBe("05101");
  choose.mockResolvedValueOnce({ view: "change", sector: "", record: "" });
  await expect(ask()).rejects.toThrow(/sector counts/);
});
it("single-industry experiment predicts the committed IDs without touching the original list or revision", async () => {
  const e = await start();
  try {
    const prior = e.result(1);
    const proposal = narrow(prior, "05101");
    expect(proposal.excluded.map((r) => r.data.registration_number)).toEqual([
      "00120001",
      "00120003",
      "00120007",
    ]);
    expect(e.list().specs).toHaveLength(1);
    expect(() => narrow(prior, "62012")).toThrow();
    const job = e.start(proposal.draft, { reuse: 1 }, false, "narrow");
    await e.tick(job.id);
    const result = e.result(job.id);
    expect(
      result.rows.filter((r) => r.decision === "unchanged").map((r) => r.key),
    ).toEqual(proposal.retained.map((r) => r.key));
    expect(result.members.length).toBe(6);
    expect(e.result(1)).toEqual(prior);
  } finally {
    e.close();
  }
});
it("a second CSV with a header alias, quoted names, two industries and one missing date matches its fixed labels", async () => {
  const result = await receipt(
    readFileSync("tests/fixtures/other-market.csv", "utf8"),
  );
  expect(result.rows.map((r) => r.decision)).toEqual([
    "new",
    "new",
    "new",
    "duplicate",
    "outside",
    "review",
  ]);
  expect(result.members.map((r) => r.data.registration_number)).toEqual([
    "NI600101",
    "09876543",
    "SC101234",
  ]);
  expect(result.run.repair).toContain("company_number");
  expect(
    result.events
      .filter((e) => e.step === "read")
      .reduce((a, e) => a + e.count, 0),
  ).toBe(6);
  expect(audit(result).reconciled).toBe(true);
  expect(metrics(result, scope).groups.map((g) => g.ids.length)).toEqual([
    2, 2,
  ]);
});
