"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CodeXml,
  Database,
  GitBranch,
  History,
  Layers,
  LockKeyhole,
  Moon,
  Pause,
  Play,
  Plus,
  Settings2,
  SkipBack,
  SkipForward,
  Square,
  StepForward,
  Sun,
  Workflow,
  X,
  Activity,
} from "lucide-react";
import type { Input, Spec, Run, Trace, Result, Preview } from "../lib/contract";
import { starter, insertFilter, validate } from "../lib/graph";
import { Canvas } from "../ui/Canvas";
import { Drawer } from "../ui/Drawer";
import { Sheet } from "../ui/Sheet";
import { Dialogs, type Panel } from "../ui/Dialogs";
import {
  blank,
  client,
  fresh,
  message,
  total,
  type Library,
} from "../ui/helpers";

function Studio({
  workspace,
  switchSpace,
  example,
}: {
  workspace: string;
  switchSpace: (s: string) => void;
  example: boolean;
}) {
  const call = useMemo(() => client(workspace), [workspace]);
  const [library, setLibrary] = useState<Library>(blank),
    [ready, setReady] = useState(false);
  const [spec, setSpec] = useState<Spec>(starter),
    [hasCard, setCard] = useState(false),
    [dirty, setDirty] = useState(false),
    [child, nest] = useState(false),
    [chosen, choose] = useState("root"),
    [input, setInput] = useState<Input>({});
  const [tab, switchTab] = useState<"config" | "trace">("config"),
    [drawer, toggle] = useState(false),
    [dialog, show] = useState<Panel>(),
    [error, report] = useState(""),
    [busy, lock] = useState(false);
  const [run, current] = useState<Run>(),
    [events, track] = useState<Trace[]>([]),
    [cursor, seek] = useState(0),
    [playing, play] = useState(false);
  const [result, results] = useState<Result>(),
    [sample, preview] = useState<Preview>();
  const [dark, theme] = useState(false),
    [mobile, phone] = useState(false),
    [after, insertAfter] = useState("");
  const nonce = useRef(""),
    timer = useRef(0);
  const active = run?.status === "running",
    paused = run?.status === "paused",
    locked = active || paused;
  const refresh = useCallback(async () => {
    const next = await call<Library>("list");
    setLibrary(next);
  }, [call]);
  function clearPlayback() {
    track([]);
    current(undefined);
    seek(0);
    play(false);
  }
  function close() {
    show(undefined);
    results(undefined);
    preview(undefined);
  }
  function select(id: string) {
    choose(id);
    toggle(true);
  }
  function configure(id: string) {
    select(id);
    switchTab("config");
  }
  function beforeReplace() {
    return !hasCard || !dirty || confirm("Discard changes to this draft?");
  }
  function update(s: Spec) {
    if (locked) return;
    setSpec(s);
    setDirty(true);
    report("");
    nonce.current = "";
    if (input.permission) setInput({ ...input, permission: false });
    if (run) clearPlayback();
  }
  function file(i: Input) {
    setInput(i);
    nonce.current = "";
    report("");
    if (!locked && i.permission === undefined) clearPlayback();
  }
  function open(s: Spec, draft = false, init = false) {
    if (!init && !beforeReplace()) return;
    clearPlayback();
    setSpec(s);
    setDirty(draft);
    setCard(true);
    nest(false);
    configure("root");
    toggle(!mobile);
    report("");
    close();
    nonce.current = "";
    const prev = library.runs.find(
      (r) =>
        r.spec.id === s.id &&
        r.spec.source === "csv" &&
        !r.source.startsWith("Correction · #"),
    );
    setInput(!draft && prev && s.source === "csv" ? { reuse: prev.id } : {});
  }
  async function perform(job: () => Promise<void>) {
    if (busy) return;
    report("");
    lock(true);
    try {
      await job();
    } catch (e) {
      report(message(e));
    } finally {
      lock(false);
    }
  }
  async function loadExample(inside: boolean) {
    const res = await fetch("/example.csv");
    if (!res.ok) throw Error("Unable to load the example.");
    const csv = await res.text();
    if (inside) {
      const draft = fresh(starter(), "UK company discovery");
      open(draft, true, true);
      nest(true);
      configure("market");
      toggle(!window.matchMedia("(max-width: 760px)").matches);
    }
    file({ csv, filename: "example.csv" });
  }
  function commitView(r: Run, t: Trace[], withConfig = true) {
    current(r);
    track(t);
    seek(t.length);
    play(false);
    if (withConfig) {
      setCard(true);
      setSpec(r.spec);
      setDirty(false);
      setInput(r.spec.source === "csv" ? { reuse: r.id } : {});
    }
  }
  function restore(r: Run) {
    if (!beforeReplace()) return;
    void perform(async () => {
      const v = await call<Pick<Result, "run" | "events">>("trace", {
        id: r.id,
      });
      commitView(v.run, v.events);
      nest(true);
      select(v.run.spec.child.nodes.find((n) => n.op === "market")!.id);
      switchTab("trace");
      toggle(!mobile);
      close();
      await refresh();
    });
  }
  useEffect(() => {
    const small = window.matchMedia("(max-width: 760px)");
    const resize = () => phone(small.matches);
    resize();
    small.addEventListener("change", resize);
    theme(localStorage.getItem("outbound-theme") === "dark");
    let disposed = false;
    async function init() {
      const l = await call<Library>("list");
      if (disposed) return;
      setLibrary(l);
      const recent =
        l.runs.find((r) => ["running", "paused"].includes(r.status)) ||
        l.runs[0];
      if (example && !l.specs.length) {
        await loadExample(true);
      } else if (
        recent &&
        ((recent.spec.revision === l.specs[0]?.revision &&
          recent.spec.id === l.specs[0]?.id) ||
          ["running", "paused"].includes(recent.status))
      ) {
        const v = await call<Pick<Result, "run" | "events">>("trace", {
          id: recent.id,
        });
        if (disposed) return;
        commitView(v.run, v.events);
        nest(true);
        choose(v.run.spec.child.nodes.find((n) => n.op === "market")!.id);
        toggle(!small.matches);
      } else if (l.specs[0]) {
        const s = l.specs[0];
        open(s, false, true);
        toggle(!small.matches);
        const saved = l.runs.find(
          (r) =>
            r.spec.id === s.id &&
            r.spec.source === "csv" &&
            !r.source.startsWith("Correction · #"),
        );
        if (saved && s.source === "csv") setInput({ reuse: saved.id });
      }
    }
    init()
      .catch((e) => report(message(e)))
      .finally(() => setReady(true));
    return () => {
      disposed = true;
      small.removeEventListener("change", resize);
    };
  }, [call]);
  useEffect(() => {
    if (!run || !active) return;
    let gone = false;
    async function poll() {
      try {
        const value = await call<Pick<Result, "run" | "events">>("trace", {
          id: run!.id,
        });
        if (gone) return;
        commitView(value.run, value.events, false);
        if (value.run.status !== "running") {
          await refresh();
          return;
        }
      } catch (e) {
        if (!gone) report(message(e));
      }
      if (!gone) timer.current = window.setTimeout(poll, 300);
    }
    timer.current = window.setTimeout(poll, 150);
    return () => {
      gone = true;
      clearTimeout(timer.current);
    };
  }, [active, run?.id, call, refresh]);
  function jump(index: number) {
    const t = events[index - 1];
    seek(index);
    if (child && t && spec.child.nodes.some((n) => n.id === t.step))
      choose(t.step);
  }
  useEffect(() => {
    if (!playing) return;
    if (cursor >= events.length) {
      play(false);
      return;
    }
    const t = setTimeout(() => jump(cursor + 1), 550);
    return () => clearTimeout(t);
  }, [playing, cursor, events]);
  const needFile = spec.source === "csv" && !input.csv && !input.reuse;
  function inspectSource() {
    configure(
      child ? spec.child.nodes.find((n) => n.op === "read")!.id : "root",
    );
  }
  function execute(op: "step" | "preview" | "run" | "save") {
    if (needFile && op !== "save") {
      inspectSource();
      report("Choose a CSV or try the fictional example.");
      return;
    }
    void perform(async () => {
      const draft = validate(spec);
      if (op === "save") {
        const saved = await call<Spec>("save", { spec: draft });
        setSpec(saved);
        setDirty(false);
        await refresh();
        return;
      }
      if (op === "preview") {
        preview(await call<Preview>("preview", { spec: draft, input }));
        return;
      }
      nonce.current ||= crypto.randomUUID();
      const r = await call<Run>("start", {
        spec: draft,
        input,
        step: op === "step",
        nonce: nonce.current,
      });
      nonce.current = "";
      commitView(r, []);
      close();
      switchTab("trace");
      toggle(!mobile);
      await refresh();
    });
  }
  function control(action: string) {
    if (
      run?.spec.source === "registry" &&
      !["stop", "pause"].includes(action) &&
      !input.permission
    ) {
      if (!library.connected) {
        show("settings");
        return;
      }
      if (
        !confirm(
          "Allow Companies House to continue these UK registration searches?",
        )
      )
        return;
      setInput({ permission: true });
    }
    void perform(async () => {
      const r = await call<Run>("control", {
        id: run!.id,
        action,
        permission: run?.spec.source === "registry",
      });
      const t = await call<Pick<Result, "run" | "events">>("trace", {
        id: r.id,
      });
      commitView(t.run, t.events, false);
      await refresh();
    });
  }
  async function acceptProposal(candidate: Spec) {
    const next = await call<Library>("list");
    if (
      next.specs.find((s) => s.id === candidate.id)?.revision !==
      candidate.revision
    )
      throw Error(
        "A newer revision exists. Reopen it to compare before editing.",
      );
    const checked = validate(candidate);
    update(checked);
    setInput({ reuse: run!.id });
    close();
    nest(true);
    configure(checked.child.nodes.find((n) => n.op === "market")!.id);
  }
  function view() {
    void perform(async () => {
      if (run) results(await call<Result>("result", { id: run.id }));
    });
  }
  function newWorkflow(name: string) {
    if (!beforeReplace()) return;
    setSpec(fresh(starter(), name));
    setCard(false);
    clearPlayback();
    toggle(false);
    setDirty(false);
    nest(false);
    close();
    report("");
  }
  function insert(id: string) {
    insertAfter(id);
    show("segment");
  }
  function add() {
    const v = insertFilter(spec, after);
    update(v.spec);
    configure(v.id);
    close();
  }
  function enter() {
    nest(true);
    configure(spec.child.nodes.find((n) => n.op === "market")!.id);
    toggle(!mobile);
  }
  const branches = spec.child.nodes;
  const status = run?.status ?? "Idle";
  const version = spec.revision ? "v" + spec.revision : "Draft";
  const params = {
    spec,
    change: update,
    input,
    setInput: file,
    library,
    chosen,
    select: configure,
    dirty,
    locked: locked || busy,
    save: () => execute("save"),
    close: () => toggle(false),
    open: enter,
    example: () => perform(() => loadExample(false)),
    connections: () => show("settings"),
    results: view,
    insert,
    preview: () => execute("preview"),
    tab,
    switchTab,
    run,
    events,
    cursor,
    seek: (i: number) => {
      play(false);
      jump(i);
    },
    report,
  };
  return (
    <div className={"studio" + (dark ? " dark" : "")}>
      <header className="workspacebar line">
        <span className="logo">
          <Layers />
        </span>
        <b>Outbound Studio</b>
        <span className="slash">/</span>
        <button onClick={() => show("space")} className="space">
          {workspace}
          <ChevronsUpDown />
        </button>
        <span className="slash hide">/</span>
        <button className="hide muted" onClick={() => show("workflow")}>
          <Workflow /> Workflow
        </button>
        <span className="grow" />
        <button
          title="Run history"
          aria-label="Run history"
          onClick={() => show("history")}
        >
          <History />
          <span className="hide">Run history</span>
        </button>
        <button
          title="Workflow definition"
          aria-label="Workflow definition"
          onClick={() => show("code")}
        >
          <CodeXml />
        </button>
        <button
          title="Connections"
          aria-label="Connections"
          onClick={() => show("settings")}
        >
          <Settings2 />
        </button>
        <span className="stem" />
        <button
          aria-label="Toggle theme"
          onClick={() => {
            theme(!dark);
            localStorage.setItem("outbound-theme", dark ? "light" : "dark");
          }}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>
      <div className="runbar line">
        <button className="workflowname" onClick={() => show("workflow")}>
          <h1>
            {hasCard || spec.id !== "discovery" ? spec.name : "New workflow"}
          </h1>
          <ChevronDown />
        </button>
        {hasCard && (
          <span className="badge mono hide">
            {version}
            {dirty && spec.revision ? " •" : ""}
          </span>
        )}
        <span className="grow" />
        {hasCard ? (
          <>
            <button
              className="secondary scope hide"
              onClick={() =>
                configure(
                  child ? branches.find((n) => n.op === "market")!.id : "root",
                )
              }
            >
              <Building2 />
              {spec.market.region || "United Kingdom"}
              <span>
                · {spec.market.codes.length}{" "}
                {spec.market.codes.length === 1 ? "industry" : "industries"}
              </span>
              <ChevronDown />
            </button>
            {locked ? (
              <>
                {paused && (
                  <button
                    className="secondary"
                    onClick={() => control("step")}
                    disabled={busy}
                  >
                    <StepForward /> Step
                  </button>
                )}
                <button
                  className="secondary"
                  onClick={() => control("stop")}
                  disabled={busy}
                >
                  <Square /> Stop
                </button>
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() => control(paused ? "resume" : "pause")}
                >
                  {paused ? (
                    <>
                      <Play />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause />
                      Pause
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                {run?.coverage.some((b) => b.state === "failed") && (
                  <button
                    className="secondary"
                    onClick={() => control("retry")}
                  >
                    Retry failed
                  </button>
                )}
                <button
                  className="secondary"
                  onClick={() => execute("preview")}
                  disabled={busy}
                >
                  Preview
                </button>
                <button
                  className="secondary"
                  aria-label="Step"
                  onClick={() => execute("step")}
                  disabled={busy}
                  title="Process one batch"
                >
                  <StepForward />
                  <span className="hide">Step</span>
                </button>
                <button
                  className="primary"
                  onClick={() => execute("run")}
                  disabled={busy}
                >
                  <Play fill="currentColor" /> Run
                </button>
              </>
            )}
          </>
        ) : (
          <button className="secondary" onClick={() => show("new")}>
            <Plus />
            New workflow
          </button>
        )}
      </div>
      {error && (
        <div className="alert line" role="alert">
          {error}
          <span className="grow" />
          <button aria-label="Dismiss" onClick={() => report("")}>
            <X />
          </button>
        </div>
      )}
      <div className="body">
        <main>
          {hasCard && child && (
            <div className="breadcrumb line">
              <button
                onClick={() => {
                  nest(false);
                  configure("root");
                  toggle(!mobile);
                }}
              >
                <ArrowLeft /> {spec.name}
              </button>
              <ChevronRight />
              <b>Discover companies</b>
              <span className="mono hide">v{spec.child.revision || 1}</span>
            </div>
          )}
          <div className={"stage" + (!hasCard ? " empty" : "")}>
            {hasCard ? (
              <>
                <div className="floatleft line group">
                  <span className={"state " + status.toLowerCase()}>
                    <i />
                    {status}
                  </span>
                  <span className="stem" />
                  <span className="mono">
                    {child ? branches.length + " steps" : "1 card"}
                  </span>
                </div>
                <div className="floatright line">
                  {run && (
                    <button className="group" onClick={view}>
                      <Database /> {spec.destination} · {total(run)}
                    </button>
                  )}
                  {child ? (
                    <button
                      disabled={locked || busy || branches.length >= 16}
                      className="group"
                      onClick={() => insert("")}
                    >
                      <Plus />
                      Add step
                    </button>
                  ) : (
                    <button className="group" onClick={enter}>
                      <GitBranch />
                      Open workflow
                    </button>
                  )}
                </div>
                <Canvas
                  key={spec.id}
                  {...{ spec, child, chosen, events, cursor, run, insert }}
                  select={select}
                  open={enter}
                  results={view}
                  locked={locked || busy}
                />
                <div className="corner mono">
                  <LockKeyhole />
                  {input.filename === "example.csv" ||
                  run?.source === "example.csv"
                    ? "Fictional CSV · Local only"
                    : spec.source === "csv"
                      ? "Local CSV · No outreach"
                      : "Read only · No outreach"}
                </div>
              </>
            ) : ready ? (
              <div className="start">
                <div className="mark">
                  <Workflow />
                </div>
                <h1>
                  {spec.id === "discovery"
                    ? "Build your first workflow"
                    : spec.name}
                </h1>
                <p>
                  Discover companies in your market and save the evidence behind
                  each match.
                </p>
                <button className="primary" onClick={() => show("add")}>
                  <Plus /> Add card
                </button>
                <button
                  className="textbutton"
                  onClick={() => {
                    location.href = "/?example=1";
                  }}
                >
                  Try a fictional example <ArrowRight />
                </button>
              </div>
            ) : (
              <p>Opening workspace…</p>
            )}
          </div>
          <footer className="line">
            <button
              aria-label="Previous event"
              disabled={!cursor || active}
              onClick={() => {
                play(false);
                jump(cursor - 1);
              }}
            >
              <SkipBack />
            </button>
            <button
              aria-label={playing ? "Pause replay" : "Replay"}
              disabled={!events.length || active}
              onClick={() => {
                if (cursor === events.length) jump(0);
                play(!playing);
                switchTab("trace");
                toggle(!mobile);
              }}
            >
              {playing ? <Pause /> : <Play fill="currentColor" />}
            </button>
            <button
              aria-label="Next event"
              disabled={cursor >= events.length || active}
              onClick={() => {
                play(false);
                jump(cursor + 1);
              }}
            >
              <SkipForward />
            </button>
            <input
              type="range"
              aria-label="Trace timeline"
              value={cursor}
              max={events.length}
              min={0}
              disabled={!events.length || active}
              onChange={(e) => {
                play(false);
                jump(Number(e.target.value));
              }}
            />
            <span className="mono">
              {cursor} / {events.length}
            </span>
            <span className="stem" />
            <button
              aria-label="Trace"
              onClick={() => {
                switchTab("trace");
                toggle(true);
              }}
              disabled={!hasCard}
            >
              <Activity />
              Trace
            </button>
          </footer>
        </main>
        {drawer && hasCard && <Drawer {...params} />}
      </div>
      {dialog && (
        <Dialogs
          key={dialog}
          panel={dialog}
          library={library}
          spec={spec}
          workspace={workspace}
          call={call}
          close={() => show(undefined)}
          choose={open}
          show={show}
          restore={restore}
          create={newWorkflow}
          changeSpace={(w) => {
            if (beforeReplace()) {
              close();
              switchSpace(w);
            }
          }}
          insert={add}
          refresh={refresh}
        />
      )}
      {(sample || result) && (
        <Sheet
          accept={acceptProposal}
          key={run?.id}
          keySpace={workspace}
          model={library.model}
          data={result}
          preview={sample}
          spec={spec}
          runs={library.runs}
          call={call}
          close={close}
          run={() => {
            close();
            execute("run");
          }}
          open={restore}
          selectReview={branches.find((n) => n.id === chosen)?.op === "review"}
          setup={() => {
            close();
            show("settings");
          }}
        />
      )}
    </div>
  );
}
export default function Page() {
  const [space, change] = useState(""),
    [example, demo] = useState(false);
  useEffect(() => {
    const flag = new URLSearchParams(location.search).has("example");
    demo(flag);
    change(
      flag
        ? "Example lab"
        : localStorage.getItem("outbound-workspace") || "PIPEY",
    );
  }, []);
  return space ? (
    <Studio
      key={space}
      workspace={space}
      example={example}
      switchSpace={(w) => {
        if (!/^[a-zA-Z][a-zA-Z0-9 _-]{0,40}$/.test(w)) return;
        change(w);
        demo(false);
        localStorage.setItem("outbound-workspace", w);
        history.replaceState(null, "", "/");
      }}
    />
  ) : null;
}
