import { useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FolderOpen,
  GitBranch,
  Globe2,
  Plus,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { Spec, Input, NodeSpec, Rule, Run, Trace } from "../lib/contract";
import { defaultRule, grants, ordered, rewire, sic } from "../lib/graph";
import { icons, types, output } from "./Canvas";
import { stamp, type Library } from "./helpers";
type Props = {
  spec: Spec;
  change: (s: Spec) => void;
  input: Input;
  setInput: (i: Input) => void;
  library: Library;
  chosen: string;
  select: (id: string) => void;
  dirty: boolean;
  locked: boolean;
  save: () => void;
  close: () => void;
  open: () => void;
  example: () => void;
  connections: () => void;
  results: () => void;
  insert: (id: string) => void;
  preview: () => void;
  tab: "config" | "trace";
  switchTab: (t: "config" | "trace") => void;
  run?: Run;
  events: Trace[];
  cursor: number;
  seek: (index: number) => void;
  report: (s: string) => void;
};
const fields = {
  company_name: "Company name",
  region: "Registered region",
  registration_number: "Registration number",
  industry_code: "SIC code",
  jurisdiction: "Jurisdiction",
  status: "Status",
};
const ops = {
  is: "Equals",
  contains: "Contains",
  in: "One of",
  present: "Is present",
  gt: "Greater than",
  lt: "Less than",
};
function Label({ children, help }: { children: ReactNode; help?: string }) {
  return (
    <div className="caption">
      {children}
      {help && <small>{help}</small>}
    </div>
  );
}
function Market({ spec: s, change }: Props) {
  const [query, setQuery] = useState(""),
    m = s.market,
    update = (patch: Partial<Spec["market"]>) =>
      change({ ...s, market: { ...m, ...patch } });
  const found = Object.entries(sic)
    .filter(
      ([code, label]) =>
        !m.codes.includes(code) &&
        (code + " " + label).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .slice(0, 12);
  return (
    <>
      <Label help={m.codes.length + " selected"}>Industries</Label>
      <div className="sectorbox">
        {m.codes.map((k) => (
          <div key={k} className="line sector">
            <span className="sic mono">{k}</span>
            {sic[k]}
            <button
              aria-label={"Remove " + sic[k]}
              onClick={() => update({ codes: m.codes.filter((v) => v !== k) })}
            >
              <X />
            </button>
          </div>
        ))}
        <div className="line search">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search industries or SIC codes"
            aria-label="Search industries or SIC codes"
          />
        </div>
        {!!query && (
          <div className="suggest">
            {found.length ? (
              found.map(([k, v]) => (
                <button
                  key={k}
                  onClick={() => {
                    update({ codes: [...m.codes, k] });
                    setQuery("");
                  }}
                >
                  <span className="mono">{k}</span> {v}
                </button>
              ))
            ) : (
              <p>No matching SIC codes.</p>
            )}
          </div>
        )}
      </div>
      <div className="twocol">
        <label>
          Registration region
          <input
            value={m.region}
            placeholder="All UK regions"
            onChange={(e) => update({ region: e.target.value })}
          />
        </label>
        <label>
          Company status
          <select
            value={m.status}
            onChange={(e) =>
              update({ status: e.target.value as typeof m.status })
            }
          >
            <option value="active">Active</option>
            <option value="liquidation">Liquidation</option>
            <option value="dissolved">Dissolved</option>
            <option value="any">All statuses</option>
          </select>
        </label>
      </div>
      <small>UK registered offices only. Hiring location is unknown.</small>
    </>
  );
}
function Source(p: Props) {
  const { spec: s, change, input, setInput, library: l } = p,
    registry = s.source === "registry";
  function toggle(source: Spec["source"]) {
    if (source !== s.source) {
      setInput({});
      change({ ...s, source, tools: grants(source) });
    }
  }
  const label = input.reuse
    ? "Frozen input · run " + input.reuse
    : input.filename;
  return (
    <>
      <Label>Company source</Label>
      <div className="toggle">
        <button aria-pressed={registry} onClick={() => toggle("registry")}>
          <Globe2 /> Companies House
        </button>
        <button aria-pressed={!registry} onClick={() => toggle("csv")}>
          <FileSpreadsheet /> CSV file
        </button>
      </div>
      {registry ? (
        <div className="quiet">
          <div className="line">
            <span className={"state " + (l.connected ? "done" : "")}>
              <i />
              {l.connected ? "Key supplied · unverified" : "Disconnected"}
            </span>
            <button className="textbutton" onClick={p.connections}>
              Connections <ArrowUpRight />
            </button>
          </div>
          <p>
            One UK query per SIC code, up to 1,000 results each. Preview reads
            the first sector only.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={!!input.permission}
              disabled={!l.connected}
              onChange={(e) => setInput({ permission: e.target.checked })}
            />
            Allow Companies House reads for these settings
          </label>
        </div>
      ) : (
        <>
          <div className="upload line">
            <Upload />
            <label className="uploadlabel">
              {label || "Choose a company CSV"}
              <input
                type="file"
                aria-label="Choose a company CSV"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (file.size > 12582912)
                      return p.report("Choose a CSV under 12 MB.");
                    setInput({ csv: await file.text(), filename: file.name });
                  }
                }}
              />
            </label>
            {label && (
              <button aria-label="Clear input" onClick={() => setInput({})}>
                <X />
              </button>
            )}
          </div>
          <div className="line resource">
            <button className="textbutton" onClick={p.example}>
              Use fictional example
            </button>
            <a href="/blank.csv" download>
              <Download /> Blank CSV
            </a>
          </div>
          {input.filename === "example.csv" && (
            <small>10 fictional rows · kept separate from real accounts</small>
          )}
          {input.csv && (
            <details>
              <summary>Registration column</summary>
              <select
                aria-label="Registration column"
                value={input.mapping ?? ""}
                onChange={(e) =>
                  setInput({
                    ...input,
                    mapping: (e.target.value || undefined) as Input["mapping"],
                  })
                }
              >
                <option value="">Auto-detect</option>
                <option>registration_number</option>
                <option>company_number</option>
              </select>
            </details>
          )}
        </>
      )}
    </>
  );
}
function Destination(p: Props) {
  return (
    <>
      <label>
        Save companies to
        <input
          list="lists"
          value={p.spec.destination}
          placeholder="Enter a new list name"
          onChange={(e) => p.change({ ...p.spec, destination: e.target.value })}
        />
      </label>
      <datalist id="lists">
        {p.library.lists.map((k) => (
          <option value={k.name} key={k.name} />
        ))}
      </datalist>
      <small>
        Choose an existing list or type a new name. Accounts outside this run
        stay on the list.
      </small>
    </>
  );
}
function Conditions({
  node,
  patch,
  p,
}: {
  node: NodeSpec;
  patch: (a: Partial<NodeSpec>) => void;
  p: Props;
}) {
  const rules = node.rules!,
    chain = ordered(p.spec.child.nodes),
    index = chain.findIndex((n) => n.id === node.id);
  const edit = (i: number, a: Partial<Rule>) =>
    patch({ rules: rules.map((r, j) => (i === j ? { ...r, ...a } : r)) });
  function move(delta: number) {
    chain.splice(index, 1);
    if (delta) chain.splice(index + delta, 0, node);
    p.change(rewire(p.spec, chain));
    if (!delta) p.select(chain[index - 1].id);
  }
  return (
    <>
      <label>
        Condition
        <select
          value={node.mode}
          onChange={(e) => patch({ mode: e.target.value as "all" | "any" })}
        >
          <option value="all">Match all rules</option>
          <option value="any">Match any rule</option>
        </select>
      </label>
      {rules.map((r, i) => (
        <div className="rule" key={i}>
          <div className="twocol">
            <select
              aria-label="Field"
              value={r.field}
              onChange={(e) =>
                edit(i, { field: e.target.value as Rule["field"] })
              }
            >
              {Object.entries(fields).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="Operator"
              value={r.op}
              onChange={(e) => edit(i, { op: e.target.value as Rule["op"] })}
            >
              {Object.entries(ops).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="line">
            {r.op !== "present" && (
              <input
                aria-label="Comparison value"
                value={r.value}
                onChange={(e) => edit(i, { value: e.target.value })}
              />
            )}
            {rules.length > 1 && (
              <button
                aria-label="Remove rule"
                onClick={() =>
                  patch({ rules: rules.filter((_, j) => j !== i) })
                }
              >
                <X />
              </button>
            )}
          </div>
        </div>
      ))}
      <button
        className="secondary"
        disabled={rules.length >= 8}
        onClick={() => patch({ rules: [...rules, defaultRule()] })}
      >
        <Plus /> Add rule
      </button>
      <div className="line position">
        <button disabled={index <= 4} onClick={() => move(-1)}>
          <ArrowUp /> Earlier
        </button>
        <button disabled={index >= chain.length - 2} onClick={() => move(1)}>
          <ArrowDown /> Later
        </button>
        <button onClick={() => move(0)}>
          <Trash2 /> Remove
        </button>
      </div>
    </>
  );
}
function Config(p: Props & { node?: NodeSpec }) {
  const { node: n, spec: s } = p,
    root = !n;
  const patch = (data: Partial<NodeSpec>) =>
    p.change({
      ...s,
      child: {
        ...s.child,
        nodes: s.child.nodes.map((a) =>
          a.id === n?.id ? { ...a, ...data } : a,
        ),
      },
    });
  const get = (id?: string) => s.child.nodes.find((n) => n.id === id);
  return (
    <>
      {root && (
        <button className="wide open" onClick={p.open}>
          <GitBranch /> Open workflow{" "}
          <span className="mono">{s.child.nodes.length} steps</span>
          <ChevronRight />
        </button>
      )}
      <fieldset disabled={p.locked}>
        {n && (
          <>
            <label>
              Step name
              <input
                value={n.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <p className="smallabout">{n.notes}</p>
          </>
        )}
        {root && (
          <label>
            Workflow name
            <input
              value={s.name}
              onChange={(e) => p.change({ ...s, name: e.target.value })}
            />
          </label>
        )}
        {(root || n?.op === "read") && <Source {...p} />}
        {(root || n?.op === "market") && <Market {...p} />}
        {(root || n?.op === "save") && <Destination {...p} />}
        {n?.op === "filter" && <Conditions node={n} patch={patch} p={p} />}
        {n && (
          <>
            <Label>Routes</Label>
            <div className="routes">
              {n.next && (
                <div>
                  Pass <span>→ {get(n.next)?.name}</span>
                </div>
              )}
              {n.unknown && (
                <div>
                  Unknown <span>→ {get(n.unknown)?.name}</span>
                </div>
              )}
              {n.fail && (
                <div>
                  Outside rule
                  <select
                    aria-label="Outside rule"
                    value={n.fail}
                    onChange={(e) => patch({ fail: e.target.value })}
                  >
                    {s.child.nodes
                      .filter((t) => ["review", "stop"].includes(t.op))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              {!n.next && (
                <div>
                  Exit{" "}
                  <span>{n.op === "save" ? s.destination : output[n.op]}</span>
                </div>
              )}
            </div>
            {(n.op === "filter" || n.op === "check") && (
              <button className="wide" onClick={() => p.insert(n.id)}>
                <Plus /> Insert condition
              </button>
            )}
            <details>
              <summary>Operator notes</summary>
              <textarea
                value={n.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
              <small>
                Notes document the step. Only the settings above affect results.
              </small>
            </details>
          </>
        )}
      </fieldset>
      {p.run && (
        <button className="wide" onClick={p.results}>
          <FolderOpen />
          View records from run {p.run.id}
          <ArrowUpRight />
        </button>
      )}
      <details>
        <summary>Inputs, outputs &amp; checks</summary>
        <p>
          {s.source === "csv"
            ? "CSV · 200 rows per batch"
            : "Registry · 100 records per page"}{" "}
          → {n ? output[n.op] : s.destination}
        </p>
        <p>
          Keep exact UK identities with a source and observation date. Route
          missing facts to review. Count each company once.
        </p>
        <pre>
          {JSON.stringify(
            n ?? { market: s.market, tools: s.tools, limits: s.limits },
            null,
            2,
          )}
        </pre>
      </details>
      <button className="wide bare" onClick={p.connections}>
        <Settings2 />
        Connections <ChevronRight />
      </button>
    </>
  );
}
export function Drawer(p: Props) {
  const n = p.spec.child.nodes.find((x) => x.id === p.chosen),
    kind = n?.op ?? "root",
    Symbol = icons[kind];
  const run = p.run;
  return (
    <aside className="drawer">
      <div className="drawtop line">
        <span className="icon">
          <Symbol />
        </span>
        <div>
          <h2>{n?.name ?? "Discover companies"}</h2>
          <small className="mono">
            {types[kind]} · v{p.spec.child.revision || 1}
            {p.dirty ? " draft" : ""}
          </small>
        </div>
        <button aria-label="Close drawer" onClick={p.close}>
          <X />
        </button>
      </div>
      <div className="tabs">
        <button
          onClick={() => p.switchTab("config")}
          aria-selected={p.tab === "config"}
        >
          Config
        </button>
        <button
          onClick={() => p.switchTab("trace")}
          aria-selected={p.tab === "trace"}
        >
          Live trace{" "}
          {p.events.length > 0 && (
            <span className="badge">{p.events.length}</span>
          )}
        </button>
      </div>
      <div className="drawbody" key={p.chosen}>
        <section hidden={p.tab !== "config"}>
          <Config {...p} node={n} />
        </section>
        {p.tab === "trace" && (
          <section>
            {run ? (
              <>
                <Label help={run.status}>
                  Run {run.id} · v{run.spec.revision}
                </Label>
                <p>
                  {run.source} · {run.processed.toLocaleString()} rows processed
                </p>
                {run.error && <p className="warning">{run.error}</p>}
                {run.repair && <p>{run.repair}</p>}
                {run.coverage.map((b) => (
                  <div key={b.label} className="line coverage">
                    <b>{b.label}</b>
                    <span>
                      {b.count} / {b.total ?? "?"} · {b.state}
                    </span>
                    {b.error && <small>{b.error}</small>}
                  </div>
                ))}
                <button className="wide open" onClick={p.results}>
                  <FolderOpen />
                  View results
                  <ChevronRight />
                </button>
                <Label help="Select to replay">Committed steps</Label>
                {p.events.map((ev, i) => (
                  <button
                    key={ev.seq}
                    className={
                      "event " +
                      (p.cursor === i + 1 ? "current" : "") +
                      (p.cursor < i + 1 ? " future" : "")
                    }
                    onClick={() => p.seek(i + 1)}
                  >
                    <i />
                    <div>
                      <b>
                        {run.spec.child.nodes.find((t) => t.id === ev.step)
                          ?.name ?? ev.step}
                      </b>
                      <small>{ev.message}</small>
                      <small className="mono">
                        {stamp(ev.at)}{" "}
                        {ev.elapsed !== undefined
                          ? " · " + ev.elapsed + " ms"
                          : ""}
                      </small>
                    </div>
                    <b>{ev.count}</b>
                  </button>
                ))}
              </>
            ) : (
              <>
                <h3>No run selected</h3>
                <p>
                  Preview checks a sample. Run saves observations and a trace
                  you can replay here.
                </p>
              </>
            )}
          </section>
        )}
      </div>
      <div className="drawfoot line">
        <small className="mono">
          {p.locked
            ? "Run in progress"
            : p.dirty
              ? "Unsaved changes"
              : "Saved locally"}
        </small>
        <button
          className="primary"
          onClick={p.save}
          disabled={!p.dirty || p.locked}
        >
          Save changes
        </button>
      </div>
    </aside>
  );
}
