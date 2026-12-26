import { useEffect, useRef, useState } from "react";
import {
  ArrowDownUp,
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  Decision,
  Preview,
  Result,
  Row,
  Spec,
  Run,
  RecordData,
} from "../lib/contract";
import {
  narrow,
  audit,
  select,
  metrics,
  compare,
  type Slice,
} from "../lib/analysis";
import { sic } from "../lib/graph";
import {
  type Call,
  download,
  included,
  label,
  stamp,
  message,
} from "./helpers";
export function Modal({
  title,
  close,
  children,
  large = false,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
  large?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={large ? "sheet" : ""}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      aria-label={title}
    >
      <div className="dialoginner">
        <div className="line modalhead">
          <h2>{title}</h2>
          <button aria-label="Close window" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
const views = {
  matches: "Matched companies",
  rows: "Source rows",
  list: "Saved list",
  review: "Review queue",
};
const initial: Slice = { view: "matches", term: "", sector: "", decision: "" };
export function Sheet({
  accept,
  model,
  keySpace,
  data,
  preview,
  spec,
  runs,
  call,
  close,
  run,
  open,
  selectReview,
  setup,
}: {
  accept: (s: Spec) => Promise<void>;
  model?: string | null;
  keySpace: string;
  data?: Result;
  preview?: Preview;
  spec: Spec;
  runs: Run[];
  call: Call;
  close: () => void;
  run: () => void;
  open: (r: Run) => void;
  selectReview: boolean;
  setup: () => void;
}) {
  const item = (preview || data?.run)!,
    rows = (preview || data)!.rows,
    saved = data?.run;
  const [scope, setScope] = useState<Slice>({
    ...initial,
    view: preview ? "rows" : selectReview ? "review" : "matches",
  });
  const [selected, inspect] = useState<Row>(),
    [page, setPage] = useState(0),
    [asc, sort] = useState(0),
    [error, warn] = useState(""),
    [baseline, compareTo] = useState<Result>(),
    [chart, showChart] = useState<ReturnType<typeof metrics>>(),
    [busy, setBusy] = useState(false);
  const [history, showHistory] = useState<Row[]>([]),
    [fix, edit] = useState<RecordData>(),
    [reason, note] = useState("");
  const [ask, asking] = useState(false),
    [question, write] = useState(""),
    [answer, say] = useState("");
  const [proposal, propose] = useState(""),
    [trial, tryRule] = useState(false);
  const scenario = proposal && data ? narrow(data, proposal) : undefined;
  const scenarioRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (trial) scenarioRef.current?.scrollIntoView({ block: "nearest" });
  }, [trial, proposal]);
  const storeKey = "view:" + keySpace + ":" + spec.id;
  function filters(next: Partial<Slice>) {
    say("");
    setScope({ ...scope, ...next });
    setPage(0);
    showChart(undefined);
  }
  const current = useRef(JSON.stringify(scope));
  current.current = JSON.stringify(scope);
  const matching = select({ rows, members: data?.members ?? [] }, scope);
  if (asc)
    matching.sort(
      (a, b) => asc * a.data.company_name.localeCompare(b.data.company_name),
    );
  const visible = matching.slice(page * 50, (page + 1) * 50);
  const codes = Array.from(
    new Set([
      ...spec.market.codes,
      ...(scope.view === "list" ? (data?.members ?? []) : rows).flatMap((r) =>
        r.data.industry_code.split(";"),
      ),
    ]),
  ).filter(Boolean);
  const accepted = rows.filter(included),
    gap = item.coverage.some((c) => c.state !== "complete");
  const checks = data && audit(data);
  const full = (r: Run) =>
    r.status === "complete" && !r.source.startsWith("Correction · #");
  const other =
    saved && full(saved)
      ? runs.filter(
          (r) =>
            r.id !== saved.id &&
            r.spec.destination === spec.destination &&
            full(r),
        )
      : [];
  const diff = baseline && compare(baseline.rows, rows);
  function pick(r?: Row) {
    inspect(r);
    warn("");
    edit(undefined);
    note("");
    showHistory([]);
  }
  async function task(fn: () => Promise<void>) {
    setBusy(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(message(e));
    } finally {
      setBusy(false);
    }
  }
  const submit = (correction?: RecordData) =>
    task(async () => {
      const r = await call<Run>("resolve", {
        id: selected?.run,
        row: selected?.row,
        reason,
        correction,
      });
      open(r);
    });
  const busyRun = saved && ["running", "paused"].includes(saved.status);
  return (
    <Modal
      title={
        selected
          ? "Account evidence"
          : preview
            ? "Preview · no list changes"
            : spec.destination + " · Run " + saved?.id
      }
      large
      close={close}
    >
      <div className="sheetbody">
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        {selected ? (
          <>
            <button className="textbutton" onClick={() => pick()}>
              <ArrowLeft /> Back to records
            </button>
            <h1>{selected.data.company_name || "Unnamed company"}</h1>
            <div className="info">
              <b>{label[selected.decision]}</b> · {selected.reason}
              {selected.resolution && <p>{selected.resolution}</p>}
            </div>
            <div className="twocol">
              <div>
                <h3>Source observation</h3>
                <dl>
                  {Object.entries(selected.data).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k.replaceAll("_", " ")}</dt>
                      <dd>
                        {k === "source_ref" && /^https?:\/\//.test(v) ? (
                          <a href={v} target="_blank" rel="noreferrer">
                            {v} <ExternalLink size={12} />
                          </a>
                        ) : (
                          v || "Unknown"
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <h3>
                  {preview ? "Proposed path" : "Run " + selected.run} · row{" "}
                  {selected.row}
                </h3>
                {selected.path.map((id) => (
                  <div key={id} className="checkrow">
                    <ShieldCheck size={15} />
                    {(
                      runs.find((r) => r.id === selected.run)?.spec ?? spec
                    ).child.nodes.find((n) => n.id === id)?.name ?? id}
                  </div>
                ))}
                <details>
                  <summary>Original source row</summary>
                  <pre>{JSON.stringify(selected.raw, null, 2)}</pre>
                </details>
                {selected.before && (
                  <details>
                    <summary>Previous values</summary>
                    <pre>{JSON.stringify(selected.before, null, 2)}</pre>
                  </details>
                )}
                {selected.key && saved && (
                  <button
                    className="wide"
                    onClick={() =>
                      task(async () =>
                        showHistory(
                          await call<Row[]>("history", {
                            id: saved.id,
                            key: selected.key,
                          }),
                        ),
                      )
                    }
                  >
                    Observation history <ChevronRight />
                  </button>
                )}
                {history.map((r) => (
                  <p key={r.run + "-" + r.row}>
                    Run {r.run} · row {r.row} · {label[r.decision]} ·{" "}
                    {stamp(r.data.observed_at)}
                  </p>
                ))}
              </div>
            </div>
            {saved &&
              !busyRun &&
              selected.decision === "review" &&
              !selected.resolution && (
                <section className="review">
                  <h3>Resolve this record</h3>
                  {fix && (
                    <div className="twocol">
                      {Object.entries(fix).map(([k, v]) => (
                        <label key={k}>
                          {k.replaceAll("_", " ")}
                          <input
                            value={v}
                            onChange={(e) =>
                              edit({ ...fix, [k]: e.target.value })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  <label>
                    Review reason
                    <input
                      value={reason}
                      onChange={(e) => note(e.target.value)}
                    />
                  </label>
                  <div className="line">
                    <button
                      className="secondary"
                      disabled={busy || !reason.trim()}
                      onClick={() => submit()}
                    >
                      Hold record
                    </button>
                    {fix ? (
                      <button
                        className="primary"
                        disabled={busy || !reason.trim()}
                        onClick={() => submit(fix)}
                      >
                        Run corrected row
                      </button>
                    ) : (
                      <button
                        className="secondary"
                        onClick={() => edit(selected.data)}
                      >
                        Correct row
                      </button>
                    )}
                  </div>
                </section>
              )}
          </>
        ) : (
          <>
            <div className="line sheettop">
              <div>
                <h2>
                  {preview
                    ? rows.length +
                      " sampled of " +
                      preview.total.toLocaleString()
                    : accepted.length.toLocaleString() + " companies in scope"}
                </h2>
                <small>
                  {spec.name} · UK · {spec.market.region || "All regions"} ·{" "}
                  {spec.market.codes.join(", ")} · {spec.market.status} ·{" "}
                  {rows.length.toLocaleString()} source rows ·{" "}
                  {spec.destination}
                </small>
              </div>
              {!preview && (
                <button
                  className="secondary"
                  onClick={() =>
                    download("run-" + saved?.id, {
                      ...data,
                      checks,
                      scope,
                      selectedRows: matching.map((r) => [r.run, r.row]),
                    })
                  }
                >
                  <Download /> Receipt
                </button>
              )}
              {preview && (
                <button className="primary" onClick={run}>
                  Run &amp; save to {spec.destination}
                </button>
              )}
            </div>
            <div className="metrics">
              {(Object.keys(label) as Decision[]).map((key) => (
                <button
                  key={key}
                  onClick={() =>
                    filters({ ...initial, view: "rows", decision: key })
                  }
                  aria-pressed={scope.decision === key}
                >
                  <small>{label[key]}</small>
                  <b>{item.counts[key].toLocaleString()}</b>
                </button>
              ))}
            </div>
            <div className="info">
              <b>
                {preview
                  ? "Sample only"
                  : saved?.status === "failed"
                    ? "Source failed"
                    : gap
                      ? "Partial coverage"
                      : rows.length
                        ? "Source checked"
                        : "No rows returned"}
              </b>{" "}
              ·{" "}
              {item.coverage
                .map(
                  (c) =>
                    c.label +
                    " " +
                    c.count +
                    "/" +
                    (c.total ?? "?") +
                    " " +
                    c.state,
                )
                .join(" · ")}{" "}
              {saved?.error ?? ""}
              {item.repair && <p>{item.repair}</p>}
              <small>
                {preview ? "Up to 25 rows. Full results can differ. " : ""}
                Market size and hiring intent remain unknown.
              </small>
              {checks && (
                <details>
                  <summary>
                    Run checks ·{" "}
                    {checks.reconciled
                      ? checks.processed
                        ? "Rows reconciled"
                        : "No rows checked"
                      : "Check totals"}{" "}
                    ·{" "}
                    {checks.sourceComplete
                      ? "Source complete"
                      : "Incomplete source"}
                  </summary>
                  <p>
                    {checks.accounted} / {checks.processed} rows have a decision
                    and reason. {checks.distinct} distinct IDs from{" "}
                    {checks.matched} matches. {checks.evidence} /{" "}
                    {checks.matched} matches have a dated source and inclusion
                    reason.
                  </p>
                  <small>
                    Calculated from this run before table filters. Accuracy and
                    missed companies need independent labels.
                  </small>
                </details>
              )}
            </div>
            {!preview && (
              <div className="line modes">
                <div className="tabs">
                  {(Object.keys(views) as (keyof typeof views)[]).map((v) => (
                    <button
                      key={v}
                      aria-selected={scope.view === v}
                      onClick={() => filters({ ...initial, view: v })}
                    >
                      {views[v]} {v === "list" && data?.members.length}
                    </button>
                  ))}
                </div>
                <select
                  disabled={!other.length}
                  aria-label="Compare to run"
                  value={baseline?.run.id ?? ""}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (!id) return compareTo(undefined);
                    void task(async () =>
                      compareTo(await call<Result>("result", { id })),
                    );
                  }}
                >
                  <option value="">Compare to run…</option>
                  {other.map((r) => (
                    <option key={r.id} value={r.id}>
                      #{r.id} · {r.spec.name} v{r.spec.revision}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {diff && (
              <div className="diff">
                <p>
                  {saved?.signature === baseline?.run.signature &&
                  saved?.spec.source === "csv"
                    ? "Same CSV input"
                    : "Inputs may differ"}{" "}
                  · Whole run compared with #{baseline?.run.id}
                </p>
                {Object.entries(diff).map(([name, group]) => (
                  <details key={name}>
                    <summary>
                      {name} · {group.length}
                    </summary>
                    {group.map((r) => (
                      <button
                        className="textbutton"
                        key={r.key}
                        onClick={() => pick(r)}
                      >
                        {r.data.company_name} · {r.key}
                      </button>
                    ))}
                  </details>
                ))}
              </div>
            )}
            <div className="line filters">
              <label className="line search">
                <Search />
                <input
                  aria-label="Search records"
                  value={scope.term}
                  placeholder="Company or registration"
                  onChange={(e) => filters({ term: e.target.value })}
                />
              </label>
              <select
                aria-label="Industry filter"
                value={scope.sector}
                onChange={(e) => filters({ sector: e.target.value })}
              >
                <option value="">All industries</option>
                {codes.map((c) => (
                  <option key={c} value={c}>
                    {sic[c] || c}
                  </option>
                ))}
              </select>
              <button
                className="textbutton"
                onClick={() => filters({ ...initial, view: scope.view })}
              >
                Clear
              </button>
              {!preview && (
                <>
                  <button
                    className="secondary"
                    onClick={() => {
                      localStorage.setItem(storeKey, JSON.stringify(scope));
                      warn("View saved on this device.");
                    }}
                  >
                    Save view
                  </button>
                  <button
                    className="secondary"
                    onClick={() => {
                      const stored = localStorage.getItem(storeKey);
                      if (stored) filters(JSON.parse(stored));
                      else warn("Save a view first.");
                    }}
                  >
                    Restore
                  </button>
                </>
              )}
            </div>
            {chart && (
              <div className="chart">
                <h3>Distinct companies by sector · {chart.total} total</h3>
                {chart.groups.map((g) => (
                  <button
                    key={g.code}
                    onClick={() =>
                      filters({
                        ...scope,
                        view: scope.view === "list" ? "list" : "matches",
                        sector: g.code,
                      })
                    }
                  >
                    <span>{sic[g.code] || g.code}</span>
                    <span>
                      <b
                        style={{
                          width: (100 * g.ids.length) / chart.total + "%",
                        }}
                      />
                    </span>
                    <span>{g.ids.length}</span>
                  </button>
                ))}
                <small>
                  Run {chart.run}. A company in two sectors appears in each.
                  Select a bar to inspect its records.
                </small>
              </div>
            )}
            <div className="datawrap">
              <table>
                <thead>
                  <tr>
                    <th>
                      <button onClick={() => sort(asc === 1 ? -1 : 1)}>
                        Company <ArrowDownUp size={13} />
                      </button>
                    </th>
                    <th>Registration</th>
                    <th>Industry</th>
                    <th>Source</th>
                    <th>First seen</th>
                    <th>Observed</th>
                    <th>Decision</th>
                    <th>Next action</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.run + "-" + r.row} onClick={() => pick(r)}>
                      <td>
                        <button>{r.data.company_name || "Unknown"}</button>
                      </td>
                      <td className="mono">
                        {r.data.registration_number || "Missing"}
                      </td>
                      <td title={r.data.industry_code}>
                        {r.data.industry_code
                          .split(";")
                          .map((c) => sic[c] || c)
                          .join(", ")}
                      </td>
                      <td>{r.data.source_ref}</td>
                      <td>
                        {stamp(r.firstSeen || r.data.observed_at).split(",")[0]}
                      </td>
                      <td>{stamp(r.data.observed_at)}</td>
                      <td>{label[r.decision]}</td>
                      <td>
                        {r.resolution
                          ? "Reviewed"
                          : r.decision === "review"
                            ? "Check row"
                            : "Inspect"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!matching.length && (
              <p>
                {gap && !preview
                  ? "No rows visible. Check source coverage."
                  : "No matching records in this view."}
              </p>
            )}
            <div className="line pager">
              <small>
                {matching.length ? page * 50 + 1 : 0}–
                {Math.min(page * 50 + 50, matching.length)} of {matching.length}
              </small>
              <button
                aria-label="Previous results"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next results"
                disabled={(page + 1) * 50 >= matching.length}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight />
              </button>
              <button
                className="textbutton"
                onClick={() =>
                  download(
                    "companies",
                    matching.map((r) => r.data),
                  )
                }
              >
                <Download />
                Export view
              </button>
            </div>
            {saved && (
              <div className="line questions">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    task(async () =>
                      showChart(await call("metrics", { id: saved.id, scope })),
                    )
                  }
                >
                  <BarChart3 /> Sector breakdown
                </button>
                <button
                  className="secondary"
                  onClick={() => filters({ ...initial, view: "review" })}
                >
                  Which rows need review?
                </button>
                {full(saved) &&
                  spec.source === "csv" &&
                  spec.market.codes.length > 1 && (
                    <button
                      className="secondary"
                      onClick={() => {
                        tryRule(!trial);
                        propose("");
                      }}
                    >
                      Test a change
                    </button>
                  )}
                <button
                  className="secondary"
                  disabled={!!busyRun}
                  onClick={() => asking(!ask)}
                >
                  Ask Eve {!model && <span className="badge">Setup</span>}
                </button>
              </div>
            )}
            {trial && saved && (
              <div className="info" ref={scenarioRef}>
                <div className="line">
                  <b>Keep one industry</b>
                  <span className="grow" />
                  <button
                    className="textbutton"
                    onClick={() => {
                      tryRule(false);
                      propose("");
                    }}
                  >
                    Discard
                  </button>
                </div>
                <small>
                  All {rows.length} rows in run #{saved.id}, regardless of table
                  filters. The saved list stays intact.
                </small>
                <select
                  aria-label="Proposed industry"
                  value={proposal}
                  onChange={(e) => propose(e.target.value)}
                >
                  <option value="">Choose an industry…</option>
                  {spec.market.codes.map((c) => (
                    <option key={c} value={c}>
                      {sic[c]} · {c}
                    </option>
                  ))}
                </select>
                {scenario && (
                  <>
                    <p>
                      <b>
                        {scenario.before} → {scenario.after} matching companies
                      </b>{" "}
                      · Keep {sic[scenario.code]} only.
                    </p>
                    <details>
                      <summary>
                        {scenario.excluded.length} companies would leave scope
                      </summary>
                      {scenario.excluded.map((r) => (
                        <button
                          className="textbutton"
                          key={r.key}
                          onClick={() => pick(r)}
                        >
                          {r.data.company_name} · {r.data.registration_number}
                        </button>
                      ))}
                    </details>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => task(() => accept(scenario.draft))}
                    >
                      Apply to draft
                    </button>
                    <small>Run or save separately on the canvas.</small>
                  </>
                )}
              </div>
            )}
            {ask && saved && (
              <div className="info">
                {model ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fixed = JSON.stringify(scope);
                      if (
                        !confirm(
                          "Send this question and selected SIC labels to " +
                            model +
                            " through Vercel AI Gateway? One analysis turn may incur charges. No rows are sent automatically.",
                        )
                      )
                        return;
                      void task(async () => {
                        const a = await call<{
                          view: string;
                          scope: Slice;
                          proposal?: string;
                          text?: string;
                          chart?: ReturnType<typeof metrics>;
                          row?: Row;
                        }>("ask", {
                          id: saved.id,
                          scope,
                          question,
                          approved: true,
                        });
                        if (current.current !== fixed)
                          return warn(
                            "View changed. Ask again for this selection.",
                          );
                        filters(a.scope);
                        if (a.proposal) {
                          tryRule(true);
                          propose(a.proposal);
                        }
                        if (a.chart) showChart(a.chart);
                        if (a.row) pick(a.row);
                        say(
                          a.text ??
                            "Sector counts for run " +
                              saved.id +
                              " are shown above.",
                        );
                      });
                    }}
                  >
                    <label>
                      Ask about run {saved.id}
                      <input
                        required
                        maxLength={350}
                        value={question}
                        placeholder="Which sectors contributed companies?"
                        onChange={(e) => write(e.target.value)}
                      />
                    </label>
                    <button className="secondary" disabled={busy}>
                      Ask Eve
                    </button>
                    <p>{answer}</p>
                  </form>
                ) : (
                  <>
                    No model is connected. Use the local evidence tools above or{" "}
                    <button className="textbutton" onClick={setup}>
                      view connections
                    </button>
                    .
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
