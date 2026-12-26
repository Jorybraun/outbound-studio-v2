import { createHash, randomUUID } from "node:crypto";
import type {
  FetchPage,
  Input,
  Preview,
  RecordData,
  Result,
  Run,
  Spec,
} from "../contract";
import { validate } from "../graph";
import { Ledger, now, type Task } from "./ledger";
import { counters, example } from "./decide";
import { stage } from "./csv";
import {
  coverage,
  sample,
  saveBatch,
  validatePage,
  complete,
  CAP,
  CSV_LIMIT,
  REGISTRY_LIMIT,
  PREVIEW_LIMIT,
} from "./batches";
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sourceStep = (r: Run) =>
  r.spec.child.nodes.find((n) => n.op === "read")!.id;
const base = (
  id: number,
  spec: Spec,
  source: string,
  signature: string,
): Run => ({
  id,
  spec,
  source,
  signature,
  created: now(),
  status: "running",
  processed: 0,
  counts: counters(),
  coverage: [],
});
function checkPermission(s: Spec, i: Input) {
  if (s.source === "registry" && (i.reuse !== undefined || i.csv !== undefined))
    throw Error(
      "Choose CSV to use a local file. Registry runs query the approved external source.",
    );
  if (s.source === "registry" && i.permission !== true)
    throw Error("Allow a Companies House request before reading this source.");
}
const active = new Set<string>();

/** Application boundary. All writes are serialized by SQLite. Provider reads
 * happen outside transactions. Late responses lose their checkpoint compare. */
export class Engine {
  private db: Ledger;
  private fetch: FetchPage;
  private file: string;
  constructor(filepath: string, fetchPage: FetchPage) {
    this.db = new Ledger(filepath);
    this.fetch = fetchPage;
    this.file = filepath === ":memory:" ? randomUUID() : filepath;
  }
  close() {
    this.db.close();
  }
  list() {
    return this.db.list();
  }
  pending() {
    return this.db.pending();
  }
  trace(id: number) {
    return { run: this.db.current(id).task.run, events: this.db.events(id) };
  }
  result(id: number): Result {
    const {
      task: { run },
      watermark,
    } = this.db.current(id);
    return {
      run,
      events: this.db.events(id),
      rows: this.db.rows(id),
      members: this.db.members(run.spec.destination, watermark),
    };
  }
  history(id: number, key: string) {
    return key ? this.db.rows(id, key) : [];
  }
  save(spec: Spec) {
    return this.db.transaction(() => this.db.save(validate(spec)));
  }
  private input(input: Input) {
    const previous = input.reuse ? this.db.source(input.reuse) : undefined;
    const csv = previous?.csv ?? input.csv;
    if (!csv)
      throw Error("Choose a CSV, use the example or reuse an earlier file.");
    const filename = (previous?.filename ?? input.filename ?? "Import.csv")
      .split(/[\\/]/)
      .at(-1)!
      .slice(0, 160);
    const data = stage(csv, input.mapping ?? previous?.mapping, filename);
    return { ...data, csv, filename };
  }
  async preview(draft: Spec, input: Input): Promise<Preview> {
    const spec = validate(draft);
    checkPermission(spec, input);
    if (spec.source === "csv") {
      const { rows, filename, repair, fixture } = this.input(input);
      this.db.scope(spec.destination, fixture);
      const checked = sample(this.db, spec, rows);
      return {
        ...checked,
        total: rows.length,
        repair,
        coverage: [
          {
            label: filename,
            count: checked.rows.length,
            total: rows.length,
            state: "sample",
          },
        ],
      };
    }
    this.db.scope(spec.destination, false);
    const [label] = spec.market.codes;
    const p = await this.fetch(spec.market, label, 0, PREVIEW_LIMIT);
    const entries = validatePage(p, PREVIEW_LIMIT, 0);
    const branches = coverage(spec).map((b) => ({
      ...b,
      state: "not sampled",
    }));
    branches[0] = {
      label,
      state: "sample",
      count: entries.length,
      total: p.total,
    };
    return {
      ...sample(this.db, spec, entries),
      total: p.total,
      coverage: branches,
    };
  }
  start(draft: Spec, input: Input, step: boolean, nonce: string): Run {
    const selected = validate(draft);
    checkPermission(selected, input);
    if (!nonce.trim() || nonce.length > 200) throw Error("Supply a run key.");
    const request = hash([selected, input, step]);
    const prior = this.db.previous(nonce, request);
    if (prior) return prior;
    const src = selected.source === "csv" ? this.input(input) : undefined;
    return this.db.transaction(() => {
      const duplicate = this.db.previous(nonce, request);
      if (duplicate) return duplicate;
      this.db.exclusive();
      this.db.scope(selected.destination, src?.fixture ?? false, true);
      const spec = this.db.save(selected);
      const id = this.db.create(spec, nonce, request);
      const signature = hash(
        src
          ? ["csv.v1", src.csv, src.mapping]
          : ["companies-house.advanced.v1", spec.market, REGISTRY_LIMIT, CAP],
      );
      const run = base(id, spec, src?.filename ?? "Companies House", signature);
      if (src) {
        this.db.storeSource(id, src.csv, src.filename, src.mapping);
        for (let i = 0; i < src.rows.length; i += CSV_LIMIT)
          this.db.stage(id, i, src.rows.slice(i, i + CSV_LIMIT));
        run.coverage = [
          {
            label: src.filename,
            count: 0,
            total: src.rows.length,
            state: "queued",
          },
        ];
        if (src.repair) {
          run.repair = src.repair;
          this.db.event(id, sourceStep(run), src.repair, 0);
        }
      } else run.coverage = coverage(spec);
      this.db.checkpoint({
        run,
        once: step,
        fixture: src?.fixture ?? false,
        attempts: 0,
      });
      return run;
    });
  }
  control(id: number, action: "pause" | "stop" | "step" | "resume" | "retry") {
    return this.db.transaction(() => {
      const { task } = this.db.current(id);
      const { run: r } = task;
      if (action === "retry") {
        if (
          !["partial", "failed"].includes(r.status) ||
          !r.coverage.some((c) => c.state === "failed")
        )
          throw Error("There are no failed sectors to retry.");
        this.db.exclusive();
        for (const s of r.coverage)
          if (s.state === "failed") {
            s.state = "queued";
            delete s.error;
          }
        delete r.error;
        r.status = "running";
        task.attempts = 0;
        task.once = false;
      } else if (
        action === "stop" &&
        ["running", "paused"].includes(r.status)
      ) {
        r.status = "stopped";
        r.error =
          "Stopped after " +
          r.processed +
          " rows. Committed changes were kept.";
      } else if (action === "pause" && r.status === "running") {
        r.status = "paused";
      } else if (
        (action === "resume" || action === "step") &&
        r.status === "paused"
      ) {
        task.once = action === "step";
        r.status = "running";
      } else throw Error("This run has changed. Refresh the current status.");
      this.db.event(
        id,
        sourceStep(r),
        r.error ??
          "Run " + r.status + " · " + action + " at row " + r.processed,
        0,
      );
      this.db.checkpoint(task);
      return r;
    });
  }
  async tick(id: number): Promise<Run> {
    const token = this.file + "#" + id;
    const { task, seq } = this.db.current(id);
    if (task.run.status !== "running" || active.has(token)) return task.run;
    active.add(token);
    try {
      if (task.run.spec.source === "registry")
        return await this.registry(task, seq);
      const r = task.run;
      const start = Date.now();
      const rows = this.db.batch(id, r.processed);
      return this.db.transaction(() => {
        const current = this.db.current(id);
        if (current.seq !== seq) return current.task.run;
        const offset = r.processed;
        saveBatch(
          this.db,
          r,
          rows,
          r.source + " · rows " + (offset + 1) + "–" + (offset + rows.length),
          Date.now() - start,
        );
        const state = r.coverage[0];
        state.count = r.processed;
        state.state = r.processed === state.total ? "complete" : "partial";
        complete(task);
        this.db.checkpoint(task);
        return r;
      });
    } catch {
      // Reload the committed cursor. Mutated in-memory counters might have
      // belonged to an aborted transaction, so never checkpoint those.
      return this.db.transaction(() => {
        const current = this.db.current(id);
        const r = current.task.run;
        if (current.seq !== seq) return r;
        r.status = "failed";
        r.error =
          "Batch failed. Prior commits remain intact. Check the source and saved definition.";
        const branch = r.coverage.find((s) =>
          ["queued", "partial", "retrying"].includes(s.state),
        );
        if (branch) {
          branch.error = r.error;
          branch.state = "failed";
        }
        this.db.event(id, sourceStep(r), r.error, 0);
        this.db.checkpoint(current.task);
        return r;
      });
    } finally {
      active.delete(token);
    }
  }
  private async registry(task: Task, seq: number) {
    const { run: r } = task;
    const sector = r.coverage.find((s) =>
      ["queued", "partial", "retrying"].includes(s.state),
    )!;
    const offset = sector.count;
    const signature = hash([
      "companies-house.advanced.v1",
      r.spec.market,
      sector.label,
    ]).slice(0, 12);
    const receipt =
      "SIC " + sector.label + " · cursor " + offset + " · " + signature;
    const start = Date.now();
    const limit = Math.min(CAP - offset, REGISTRY_LIMIT);
    let entries, total: number;
    try {
      const p = await this.fetch(r.spec.market, sector.label, offset, limit);
      entries = validatePage(p, limit, offset);
      if (sector.total !== null && sector.total !== p.total)
        throw Error("Source total changed during retrieval.");
      total = p.total;
    } catch (error) {
      return this.db.transaction(() => {
        const current = this.db.current(r.id);
        if (current.seq !== seq) return current.task.run;
        const retryable =
          (error as { retryable?: boolean } | null)?.retryable !== false;
        const attempt = ++task.attempts;
        sector.state =
          attempt >= r.spec.limits.attempts || !retryable
            ? "failed"
            : "retrying";
        if (sector.state === "failed") task.attempts = 0;
        sector.error = retryable
          ? "Registry unavailable or returned incomplete data."
          : "Request refused. Check the connection or response format.";
        this.db.event(
          r.id,
          sourceStep(r),
          receipt +
            " · attempt " +
            attempt +
            " · " +
            sector.state +
            ". " +
            sector.error,
          0,
          Date.now() - start,
        );
        complete(task);
        this.db.checkpoint(task);
        return r;
      });
    }
    return this.db.transaction(() => {
      const current = this.db.current(r.id);
      if (current.seq !== seq) return current.task.run;
      sector.count += entries.length;
      sector.total = total;
      sector.state =
        sector.count >= total
          ? "complete"
          : sector.count >= CAP
            ? "limited"
            : "partial";
      task.attempts = 0;
      delete sector.error;
      saveBatch(
        this.db,
        r,
        entries,
        receipt + " · " + sector.count + " of " + total + " · " + sector.state,
        Date.now() - start,
      );
      complete(task);
      this.db.checkpoint(task);
      return r;
    });
  }
  resolve(
    id: number,
    position: number,
    reason: string,
    correction?: RecordData,
  ) {
    return this.db.transaction(() => {
      const note = reason.trim();
      if (!note || note.length > 1000)
        throw Error("Enter a review reason (up to 1,000 characters).");
      const {
        task: { run, fixture },
      } = this.db.current(id);
      const original = this.db.rows(id).find((r) => r.row === position);
      if (!original || original.decision !== "review" || original.resolution)
        throw Error("Choose an unresolved review row.");
      if (run.status === "running" || run.status === "paused")
        throw Error("Wait for the run to finish before reviewing a row.");
      if (!correction) {
        this.db.decide(id, position, note);
        return run;
      }
      this.db.exclusive();
      if (example(correction.source_ref) !== fixture)
        throw Error("A correction cannot change the source environment.");
      const sig = hash([id, position, note, correction]);
      const rev = this.db.create(run.spec, "review:" + randomUUID(), sig);
      const fixed = base(
        rev,
        run.spec,
        "Correction · #" + id + " row " + position,
        sig,
      );
      fixed.status = "complete";
      fixed.coverage = [
        { label: fixed.source, count: 1, total: 1, state: "complete" },
      ];
      this.db.event(rev, sourceStep(run), fixed.source + " · " + note, 0);
      saveBatch(
        this.db,
        fixed,
        [{ data: correction, raw: { ...correction } }],
        fixed.source,
        0,
      );
      if (fixed.counts.review)
        throw Error(
          "Correction still needs review. " + this.db.rows(rev)[0].reason,
        );
      if (run.spec.source === "csv") {
        const fields = [
          "company_name",
          "registration_number",
          "industry_code",
          "status",
          "region",
          "jurisdiction",
          "source_ref",
          "observed_at",
        ] as const;
        const values = fields.map(
          (k) => '"' + (correction[k] ?? "").replaceAll('"', '""') + '"',
        );
        this.db.storeSource(
          rev,
          fields.join(",") + "\n" + values.join(","),
          fixed.source,
          "registration_number",
        );
      }
      this.db.checkpoint({ run: fixed, once: false, fixture, attempts: 0 });
      this.db.decide(id, position, note + " · corrected in #" + rev, rev);
      return fixed;
    });
  }
}
