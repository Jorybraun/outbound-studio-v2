import {
  DatabaseSync,
  type SQLInputValue,
  type StatementSync,
} from "node:sqlite";
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import type { Input, Overview, Row, Run, Spec, Trace } from "../contract";
import { accepted } from "./decide";
import type { Entry } from "./batches";

export type Task = {
  run: Run;
  once: boolean;
  attempts: number;
  fixture: boolean;
};
export const now = () => new Date().toISOString();

const schema = `
 CREATE TABLE IF NOT EXISTS definitions (
  workflow TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)), at TEXT NOT NULL,
  PRIMARY KEY(workflow,revision)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS destinations (
  name TEXT PRIMARY KEY, fixture INTEGER NOT NULL CHECK(fixture IN (0,1))
 ) STRICT;
 CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, workflow TEXT NOT NULL, revision INTEGER NOT NULL, nonce TEXT UNIQUE NOT NULL, request TEXT NOT NULL,
  FOREIGN KEY(workflow,revision) REFERENCES definitions(workflow,revision)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS checkpoints (
  seq INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs(id), data TEXT NOT NULL CHECK(json_valid(data)),
  watermark INTEGER NOT NULL, at TEXT NOT NULL
 ) STRICT;
 CREATE INDEX IF NOT EXISTS checkpoints_by_job ON checkpoints(job,seq);
 CREATE TABLE IF NOT EXISTS csv_sources (
  job INTEGER PRIMARY KEY REFERENCES jobs(id), body TEXT NOT NULL, filename TEXT NOT NULL, mapping TEXT NOT NULL
 ) STRICT;
 CREATE TABLE IF NOT EXISTS csv_pages (
  job INTEGER NOT NULL REFERENCES jobs(id), base INTEGER NOT NULL, entries TEXT NOT NULL, PRIMARY KEY(job,base)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS trace_events (
  job INTEGER NOT NULL REFERENCES jobs(id), seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(job,seq)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS accounts (identity TEXT PRIMARY KEY) STRICT;
 CREATE TABLE IF NOT EXISTS observations (
  seq INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs(id), position INTEGER NOT NULL, identity TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)), UNIQUE(job,position)
 ) STRICT;
 CREATE INDEX IF NOT EXISTS evidence_by_key ON observations(identity,seq);
 CREATE TABLE IF NOT EXISTS list_observations (
  seq INTEGER PRIMARY KEY REFERENCES observations(seq), destination TEXT NOT NULL, identity TEXT NOT NULL REFERENCES accounts(identity),
  job INTEGER NOT NULL REFERENCES jobs(id), UNIQUE(job,identity)
 ) STRICT;
 CREATE INDEX IF NOT EXISTS list_by_key ON list_observations(destination,identity,seq);
 CREATE TABLE IF NOT EXISTS changes (
  seq INTEGER PRIMARY KEY REFERENCES list_observations(seq), kind TEXT NOT NULL CHECK(kind IN ('new','updated'))
 ) STRICT;
 CREATE TABLE IF NOT EXISTS decisions (
  observation INTEGER PRIMARY KEY REFERENCES observations(seq), note TEXT NOT NULL,
  correction INTEGER REFERENCES jobs(id), at TEXT NOT NULL
 ) STRICT;
 PRAGMA user_version=1;
`;

const latest = `SELECT c.* FROM checkpoints c
 JOIN (SELECT MAX(seq) seq FROM checkpoints GROUP BY job) t ON t.seq=c.seq`;
const evidence = `SELECT o.data,d.note FROM observations o LEFT JOIN decisions d ON d.observation=o.seq `;

/** A single local database is one workspace. Every row including the cursor
 * is append-only. Each checkpoint references a fixed prefix of observations. */
export class Ledger {
  private db: DatabaseSync;
  private statements = new Map<string, StatementSync>();
  constructor(file: string) {
    if (file !== ":memory:")
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec(
      "PRAGMA foreign_keys=ON;PRAGMA busy_timeout=3000;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL",
    );
    if (Number(this.db.prepare("PRAGMA user_version").get()?.user_version) > 1)
      throw Error("This workspace requires a newer version of Studio.");
    this.transaction(() => {
      this.db.exec(schema);
      for (const table of [
        "definitions",
        "destinations",
        "jobs",
        "checkpoints",
        "csv_sources",
        "csv_pages",
        "trace_events",
        "accounts",
        "observations",
        "list_observations",
        "changes",
        "decisions",
      ])
        for (const op of ["DELETE", "UPDATE"])
          this.db.exec(
            `CREATE TRIGGER IF NOT EXISTS no_${op}_${table} BEFORE ${op} ON ${table} BEGIN SELECT RAISE(ABORT, 'Immutable history'); END`,
          );
    });
  }
  close() {
    if (this.db.isOpen) this.db.close();
  }
  private sql(query: string) {
    if (!this.statements.has(query))
      this.statements.set(query, this.db.prepare(query));
    return this.statements.get(query)!;
  }
  private bodies<T>(query: string, ...args: SQLInputValue[]): T[] {
    return this.sql(query)
      .all(...args)
      .map((x) => JSON.parse(String(x.data)) as T);
  }
  transaction<T>(write: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const data = write();
      this.db.exec("COMMIT");
      return data;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  list(): Overview {
    const runs = this.bodies<Task>(latest + " ORDER BY job DESC").map(
      (t) => t.run,
    );
    const counts = new Map(
      this.sql(
        "select destination,count(distinct identity) n from list_observations group by destination",
      )
        .all()
        .map((r) => [String(r.destination), Number(r.n)]),
    );
    const specs = this.bodies<Spec>(
      "select body data from definitions order by rowid desc",
    );
    const lists = Array.from(
      new Set(specs.map((s) => s.destination)),
      (name) => ({ name, count: counts.get(name) ?? 0 }),
    );
    return { specs, runs, lists };
  }
  pending() {
    return this.sql(
      `select job from (${latest}) where json_extract(data,'$.run.status')='running'`,
    )
      .all()
      .map((r) => Number(r.job));
  }
  exclusive() {
    if (
      this.sql(
        `select 1 from (${latest}) where json_extract(data,'$.run.status') in ('running','paused') limit 1`,
      ).get()
    )
      throw Error("Finish or stop the current run first.");
  }
  save(draft: Spec) {
    const newest = this.sql(
      "select body from definitions where workflow=? order by revision desc limit 1",
    ).get(draft.id);
    const prior: Spec | undefined = newest && JSON.parse(String(newest.body));
    if (draft.revision !== (prior?.revision ?? 0))
      throw Error(
        "A different revision is current. Reopen it or save a new workflow.",
      );
    if (prior && JSON.stringify(prior) === JSON.stringify(draft)) return prior;
    const versions = this.bodies<Spec>(
      "select body data from definitions where json_extract(body,'$.child.id')=? order by json_extract(body,'$.child.revision') desc",
      draft.child.id,
    );
    const same = versions.find(
      (v) =>
        JSON.stringify(v.child.nodes) === JSON.stringify(draft.child.nodes),
    );
    const child = {
      ...draft.child,
      revision: same?.child.revision ?? (versions[0]?.child.revision ?? 0) + 1,
    };
    const value = { ...draft, revision: draft.revision + 1, child };
    this.sql("insert into definitions values(?,?,?,?)").run(
      draft.id,
      value.revision,
      JSON.stringify(value),
      now(),
    );
    return value;
  }
  scope(destination: string, fixture: boolean, write = false) {
    const found = this.sql("select fixture from destinations where name=?").get(
      destination,
    );
    if (found && Boolean(found.fixture) !== fixture)
      throw Error(
        "Choose a different output list. Keep fictional examples and actual records separate.",
      );
    if (!found && write)
      this.sql("insert into destinations values(?,?)").run(
        destination,
        Number(fixture),
      );
  }
  create(spec: Spec, nonce: string, request: string) {
    return Number(
      this.sql(
        "insert into jobs(workflow,revision,nonce,request) values(?,?,?,?)",
      ).run(spec.id, spec.revision, nonce, request).lastInsertRowid,
    );
  }
  previous(nonce: string, request: string) {
    const existing = this.sql("select id,request from jobs where nonce=?").get(
      nonce,
    );
    if (!existing) return;
    if (existing.request !== request)
      throw Error("That run key was used with a different request.");
    return this.current(Number(existing.id)).task.run;
  }
  current(id: number) {
    const row = this.sql(
      "select seq,watermark,data from checkpoints where job=? order by seq desc limit 1",
    ).get(id);
    if (!row) throw Error("Unknown run in this workspace.");
    return {
      seq: Number(row.seq),
      watermark: Number(row.watermark),
      task: JSON.parse(String(row.data)) as Task,
    };
  }
  checkpoint(task: Task) {
    this.sql(
      "insert into checkpoints(job,data,watermark,at) values(?,?,(select coalesce(max(seq),0) from observations),?)",
    ).run(task.run.id, JSON.stringify(task), now());
  }
  event(
    id: number,
    step: string,
    message: string,
    count: number,
    elapsed?: number,
    from?: Record<string, number>,
  ) {
    const seq = Number(
      this.sql(
        "select coalesce(max(seq),0)+1 n from trace_events where job=?",
      ).get(id)!.n,
    );
    const value: Trace = {
      seq,
      at: now(),
      step,
      message,
      count,
      elapsed,
      from,
    };
    this.sql("insert into trace_events values(?,?,?)").run(
      id,
      seq,
      JSON.stringify(value),
    );
  }
  events(id: number) {
    return this.bodies<Trace>(
      "select data from trace_events where job=? order by seq",
      id,
    );
  }
  source(id: number): Input {
    const src = this.sql(
      "select body,filename,mapping from csv_sources where job=?",
    ).get(id);
    if (!src) throw Error("Choose a run with a saved CSV.");
    return {
      csv: String(src.body),
      filename: String(src.filename),
      mapping: src.mapping as Input["mapping"],
    };
  }
  storeSource(id: number, csv: string, filename: string, mapping: string) {
    this.sql("insert into csv_sources values(?,?,?,?)").run(
      id,
      csv,
      filename,
      mapping,
    );
  }
  stage(id: number, base: number, entries: Entry[]) {
    this.sql("insert into csv_pages values(?,?,?)").run(
      id,
      base,
      JSON.stringify(entries),
    );
  }
  batch(id: number, base: number): Entry[] {
    return JSON.parse(
      String(
        this.sql("select entries from csv_pages where job=? and base=?").get(
          id,
          base,
        )?.entries,
      ),
    );
  }
  prior(destination: string, key: string): Row | undefined {
    const d = this.sql(
      "select o.data from list_observations l join observations o using(seq) where l.destination=? and l.identity=? order by l.seq desc limit 1",
    ).get(destination, key);
    return d && JSON.parse(String(d.data));
  }
  duplicate(job: number, key: string): Row | undefined {
    const d = this.sql(
      "select o.data from list_observations l join observations o using(seq) where l.job=? and l.identity=?",
    ).get(job, key);
    return d && JSON.parse(String(d.data));
  }
  record(destination: string, row: Row) {
    const seq = this.sql(
      "insert into observations(job,position,identity,data) values(?,?,?,?)",
    ).run(row.run, row.row, row.key, JSON.stringify(row)).lastInsertRowid;
    if (!accepted(row)) return;
    this.sql("insert into accounts values(?) on conflict do nothing").run(
      row.key,
    );
    this.sql("insert into list_observations values(?,?,?,?)").run(
      seq,
      destination,
      row.key,
      row.run,
    );
    if (row.decision !== "unchanged")
      this.sql("insert into changes values(?,?)").run(seq, row.decision);
  }
  members(destination: string, through: number) {
    return this.bodies<Row>(
      `select o.data from observations o join (
   select max(seq) seq from list_observations where destination=? and seq<=? group by identity
  ) latest using(seq) order by o.seq`,
      destination,
      through,
    );
  }
  rows(id: number, key?: string) {
    const entries =
      key !== undefined
        ? this.sql(
            evidence + "where o.identity=? and o.seq<=? order by o.seq desc",
          ).all(key, this.current(id).watermark)
        : this.sql(evidence + "where o.job=? order by o.position").all(id);
    return entries.map(
      (x) =>
        ({
          ...JSON.parse(String(x.data)),
          resolution: x.note ?? undefined,
        }) as Row,
    );
  }
  decide(id: number, row: number, reason: string, correction?: number) {
    this.sql(
      "insert into decisions values((select seq from observations where job=? and position=?),?,?,?)",
    ).run(id, row, reason, correction ?? null, now());
  }
}
