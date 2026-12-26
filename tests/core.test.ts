import { it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FetchPage, RecordData, Spec } from "../lib/contract";
import { starter, grants } from "../lib/graph";
import { Engine } from "../lib/core";

const databases = new Set<Engine>();
const engine = (
  source: FetchPage = async () => {
    throw Error("unexpected network");
  },
  path = ":memory:",
) => {
  const e = new Engine(path, source);
  databases.add(e);
  return e;
};
afterEach(() => {
  for (const e of databases) e.close();
  databases.clear();
});
const row = (number: string, code = "64191"): RecordData => ({
  company_name: "Test group",
  registration_number: number,
  industry_code: code,
  status: "active",
  jurisdiction: "GB",
  source_ref: "example:observation-" + number,
  observed_at: "2026-01-01T00:00:00Z",
});
const frozen = [
  row("00120000"),
  row("SC000001"),
  row("00120002", "05101"),
  row("00120003"),
  row("00120004", "05101"),
  row("00120005"),
  row("00120000", "05101"),
  row("00120007", "70229"),
  row(""),
  { ...row("00120009"), observed_at: "" },
];
const csv = (items: RecordData[]) =>
  [
    Object.keys(items[0]).join(","),
    ...items.map((i) => Object.values(i).join(",")),
  ].join("\n");
const demo = { csv: csv(frozen), filename: "example.csv" };
const expected = [
  "00120000",
  "SC000001",
  "00120002",
  "00120003",
  "00120004",
  "00120005",
].sort();
it("market scope, identity precision and evidence coverage", async () => {
  const e = engine();
  const p = await e.preview(starter(), demo);
  expect(p.counts).toEqual({
    new: 6,
    updated: 0,
    unchanged: 0,
    duplicate: 1,
    outside: 1,
    review: 2,
  });
  expect(e.list()).toEqual({ specs: [], runs: [], lists: [] });
  const r = e.start(starter(), demo, false, "import-one");
  expect((await e.tick(r.id)).status).toBe("complete");
  const result = e.result(r.id);
  expect(result.rows).toHaveLength(10);
  expect(result.members.map((m) => m.data.registration_number).sort()).toEqual(
    expected,
  );
  expect(
    result.members.every(
      (m) =>
        m.reason &&
        m.data.source_ref &&
        m.data.observed_at &&
        m.path.length >= 5,
    ),
  ).toBe(true);
  expect(result.rows.find((m) => m.decision === "outside")?.path.at(-1)).toBe(
    r.spec.child.nodes.find((n) => n.op === "stop")?.id,
  );
  expect(
    result.rows
      .filter((m) => m.decision === "review")
      .every(
        (m) =>
          m.path.at(-1) ===
          r.spec.child.nodes.find((n) => n.op === "review")?.id,
      ),
  ).toBe(true);
  const repeat = e.start(r.spec, { reuse: r.id }, false, "import-two");
  expect((await e.tick(repeat.id)).counts.unchanged).toBe(6);
  expect(e.result(r.id)).toEqual(result);
  expect(e.list().lists[0].count).toBe(6);
});
it("child isolation and stale edit rejection", async () => {
  const e = engine();
  const bank = e.save(starter());
  const mine = e.save({ ...starter(), id: "mine", name: "Mining" });
  const later = e.save({
    ...bank,
    child: {
      ...bank.child,
      nodes: bank.child.nodes.map((n, i) =>
        i === 0 ? { ...n, notes: "Review market" } : n,
      ),
    },
  });
  expect(later.child.revision).toBe(bank.child.revision + 1);
  expect(() => e.save({ ...bank, name: "Stale" })).toThrow();
  expect(e.list().specs).toEqual(expect.arrayContaining([bank, mine, later]));
});
it("recovery accepts only a single approved alias or explicit mapping", async () => {
  const e = engine();
  const good = {
    ...demo,
    csv: demo.csv.replace("registration_number", "company_number"),
  };
  expect((await e.preview(starter(), good)).repair).toBeTruthy();
  expect((await e.preview(starter(), good)).counts.new).toBe(6);
  const bad = {
    ...demo,
    csv: "company_number," + demo.csv.replaceAll("\n", "\n00333333,"),
  };
  expect(() => e.start(starter(), bad, false, "bad")).toThrow(
    /column|mapping/i,
  );
  expect(e.list().runs).toHaveLength(0);
  expect(
    (await e.preview(starter(), { ...bad, mapping: "registration_number" }))
      .counts.new,
  ).toBe(6);
});
it("replay and retry preserve each checkpoint across two restarts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-checkpoint-"));
  const path = join(dir, "local.sqlite3");
  try {
    const records = Array.from({ length: 451 }, (_, i) =>
      row(String(i).padStart(8, "0")),
    );
    const src = { csv: csv(records) };
    const a = engine(undefined, path);
    const config = starter();
    const first = a.start(config, src, true, "once");
    const checkpoint = await a.tick(first.id);
    expect(checkpoint.status).toBe("paused");
    const pinned = a.result(first.id);
    a.close();
    const b = engine(undefined, path);
    expect(b.result(first.id)).toEqual(pinned);
    b.control(first.id, "resume");
    await b.tick(first.id);
    b.close();
    const c = engine(undefined, path);
    expect(c.pending()).toEqual([first.id]);
    await c.tick(first.id);
    expect(c.result(first.id).members).toHaveLength(451);
    expect(c.start(config, src, true, "once").id).toBe(first.id);
    expect(c.list().runs).toHaveLength(1);
    c.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("partial registry failure isolates one branch and retry cannot repeat settled pages", async () => {
  const calls: string[] = [];
  let fail = true;
  const e = engine(async (m, c) => {
    calls.push(c);
    if (fail && c === "64191") throw Error("network temporarily down");
    return {
      rows: [
        {
          ...row(c === "64191" ? "00000001" : "00000002", c),
          source_ref: "https://example.invalid/register",
        },
      ],
      total: 1,
    };
  });
  const spec: Spec = {
    ...starter(),
    source: "registry",
    tools: grants("registry"),
  };
  expect(() => e.start(spec, {}, false, "no")).toThrow();
  const r = e.start(spec, { permission: true }, false, "registry-run");
  while (e.pending().length) await e.tick(r.id);
  expect(e.result(r.id).run.status).toBe("partial");
  expect(calls.filter((c) => c === "64191")).toHaveLength(3);
  expect(e.result(r.id).members).toHaveLength(1);
  fail = false;
  e.control(r.id, "retry");
  while (e.pending().length) await e.tick(r.id);
  expect(calls.filter((c) => c === "05101")).toHaveLength(1);
  expect(e.result(r.id).members).toHaveLength(2);
  expect(e.result(r.id).run.status).toBe("complete");
});

it("a blank input does not save a definition, step on a saved file waits at exactly one page", async () => {
  const e = engine();
  expect(() => e.start(starter(), {}, true, "blank")).toThrow(/CSV/);
  expect(e.list().specs).toHaveLength(0);
  const input = {
    csv: csv(
      Array.from({ length: 405 }, (_, i) => row(String(i).padStart(8, "0"))),
    ),
  };
  const first = e.start(starter(), input, true, "start");
  const paused = await e.tick(first.id);
  expect([paused.status, paused.processed]).toEqual(["paused", 200]);
  expect(await e.tick(first.id)).toEqual(paused);
  e.control(first.id, "step");
  expect((await e.tick(first.id)).processed).toBe(400);
  expect(e.control(first.id, "stop").status).toBe("stopped");
  const other = e.start(first.spec, { reuse: first.id }, true, "repeat");
  expect((await e.tick(other.id)).counts.unchanged).toBe(200);
  expect(e.result(first.id).members).toHaveLength(400);
  expect(e.result(other.id).members).toHaveLength(400);
});
it("a human can hold one row and correct another without replaying unaffected records", async () => {
  const e = engine();
  const r = e.start(starter(), demo, false, "bad-fields");
  await e.tick(r.id);
  const prior = e.result(r.id);
  expect(() => e.resolve(r.id, 9, "")).toThrow();
  expect(() =>
    e.resolve(r.id, 9, "bad time", { ...row("00122001"), observed_at: "" }),
  ).toThrow(/review/);
  expect(() =>
    e.resolve(r.id, 9, "bad evidence", {
      ...row("00122001"),
      source_ref: "https://example.invalid",
    }),
  ).toThrow(/environment/);
  expect(e.list().runs).toHaveLength(1);
  e.resolve(r.id, 10, "Await dated evidence.");
  expect(() => e.resolve(r.id, 10, "duplicate")).toThrow();
  const fixed = e.resolve(r.id, 9, "Verified with fixture 2", {
    ...row("00122001"),
    company_name: 'New, "corrected" company',
  });
  expect(fixed.processed).toBe(1);
  expect(fixed.counts.new).toBe(1);
  expect(e.result(r.id).members).toEqual(prior.members);
  expect(e.result(r.id).events).toEqual(prior.events);
  expect(e.result(r.id).rows[9].resolution).toBe("Await dated evidence.");
  expect(e.result(fixed.id).members).toHaveLength(7);
  const verify = e.start(r.spec, { reuse: fixed.id }, false, "correction-copy");
  expect((await e.tick(verify.id)).counts.unchanged).toBe(1);
  expect(e.result(verify.id).rows[0].data.company_name).toBe(
    'New, "corrected" company',
  );
});
it("fictional evidence, real list membership and review permissions cannot be mixed", async () => {
  const e = engine();
  const r = e.start(starter(), demo, false, "one");
  await e.tick(r.id);
  const real = {
    csv: csv([
      { ...row("00120000"), source_ref: "https://example.invalid/local-test" },
    ]),
  };
  await expect(e.preview(r.spec, real)).rejects.toThrow(/list/);
  expect(() => e.start(r.spec, real, false, "same-destination")).toThrow(
    /list/,
  );
  expect(() =>
    e.start(
      r.spec,
      { csv: demo.csv.replace("example:", "file:") },
      false,
      "mixed",
    ),
  ).toThrow(/separate/);
  const next = e.start(
    { ...r.spec, destination: "UK accounts" },
    real,
    false,
    "other-list",
  );
  expect((await e.tick(next.id)).counts.new).toBe(1);
  expect(
    e
      .list()
      .lists.map((l) => l.count)
      .sort(),
  ).toEqual([1, 6]);
});
it("a nested segment compares fixed inputs without deleting prior membership", async () => {
  const e = engine();
  const r = e.start(starter(), demo, false, "base");
  await e.tick(r.id);
  const { insertFilter } = await import("../lib/graph");
  const { spec, id } = insertFilter(r.spec, "check");
  const f = spec.child.nodes.find((node) => node.id === id)!;
  f.rules = [{ field: "industry_code", op: "is", value: "05101" }];
  const draft = await e.preview(spec, { reuse: r.id });
  expect(draft.counts.unchanged).toBe(2);
  expect(draft.counts.updated).toBe(1);
  expect(draft.counts.outside).toBe(5);
  expect(e.list().specs).toHaveLength(1);
  const child = e.start(spec, { reuse: r.id }, false, "segment");
  expect((await e.tick(child.id)).counts).toEqual(draft.counts);
  expect(e.result(child.id).members).toHaveLength(6);
  expect(e.result(r.id).run.spec).toEqual(r.spec);
  expect(
    e.result(child.id).events.some((ev) => ev.step === id && ev.count === 7),
  ).toBe(true);
  f.mode = "any";
  f.rules = [
    { field: "region", op: "present", value: "" },
    { field: "industry_code", op: "in", value: "05101, 05102" },
  ];
  const unknown = await e.preview(spec, { reuse: r.id });
  expect(unknown.counts.review).toBe(6);
  expect(unknown.counts.unchanged).toBe(3);
});
it("a stop during a source request discards the pending page", async () => {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const e = engine(async () => {
    await wait;
    return {
      total: 1,
      rows: [{ ...row("00000001"), source_ref: "https://example.invalid/1" }],
    };
  });
  const r = e.start(
    { ...starter(), source: "registry", tools: grants("registry") },
    { permission: true },
    false,
    "net",
  );
  const pending = e.tick(r.id);
  e.control(r.id, "stop");
  release();
  expect((await pending).status).toBe("stopped");
  expect(e.result(r.id).rows).toHaveLength(0);
  expect(e.list().lists[0].count).toBe(0);
});
it("changed facts create one business event, replays and repeated facts create none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-audit-"));
  const file = join(dir, "db.sqlite");
  try {
    const e = engine(undefined, file);
    const first = e.start(starter(), demo, false, "first");
    await e.tick(first.id);
    const later = {
      ...row("00120000"),
      company_name: "Updated",
      observed_at: "2026-01-02T00:00:00Z",
    };
    const next = e.start(first.spec, { csv: csv([later]) }, false, "second");
    expect((await e.tick(next.id)).counts.updated).toBe(1);
    const before = e.result(next.id).rows[0].before;
    expect(before?.company_name).toBe("Test group");
    const repeat = e.start(first.spec, { reuse: next.id }, false, "repeat");
    expect((await e.tick(repeat.id)).counts.unchanged).toBe(1);
    const { DatabaseSync } = await import("node:sqlite");
    const check = new DatabaseSync(file);
    try {
      expect(check.prepare("select count(*) n from changes").get()?.n).toBe(7);
      const version = () =>
        check.prepare("pragma data_version").get()?.data_version;
      const original = version();
      expect(e.history(first.id, e.result(next.id).rows[0].key)).toHaveLength(
        2,
      );
      expect(e.result(first.id).members).toHaveLength(6);
      expect(e.trace(next.id).events.length).toBeGreaterThan(0);
      expect(version()).toBe(original);
      expect(() => check.exec("delete from observations")).toThrow(/Immutable/);
    } finally {
      check.close();
      e.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("bounded 10,000 row import reconciles the input and reports elapsed time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "studio-volume-"));
  const e = engine(undefined, join(dir, "load.sqlite"));
  try {
    const src = {
      csv: csv(
        Array.from({ length: 10000 }, (_, i) =>
          row(String(i + 1).padStart(8, "0")),
        ),
      ),
    };
    const t = performance.now();
    const run = e.start(starter(), src, false, "benchmark");
    const staged = performance.now();
    while (e.pending().length) await e.tick(run.id);
    const done = performance.now();
    const check = e.result(run.id);
    const rendered = performance.now();
    console.log(
      "studio-load " +
        JSON.stringify({
          rows: check.rows.length,
          accounts: check.members.length,
          stagedMs: Math.round(staged - t),
          committedMs: Math.round(done - t),
          readbackMs: Math.round(rendered - done),
        }),
    );
    expect(check.run.status).toBe("complete");
    expect(check.run.counts.new).toBe(10000);
    expect(check.rows.length).toBe(10000);
    expect(new Set(check.members.map((m) => m.key)).size).toBe(10000);
  } finally {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 45000);
