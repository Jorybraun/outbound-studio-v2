import { useRef, useState } from "react";
import {
  ChevronRight,
  Download,
  Upload,
  Folder,
  Plus,
  GitBranch,
  Workflow,
  Building2,
} from "lucide-react";
import type { Spec, Run } from "../lib/contract";
import { validate, starter } from "../lib/graph";
import {
  type Call,
  type Library,
  message,
  download,
  stamp,
  last,
  fresh,
  total,
} from "./helpers";
import { Modal } from "./Sheet";
export type Panel =
  | "add"
  | "workflow"
  | "history"
  | "settings"
  | "code"
  | "space"
  | "segment"
  | "new";
const titles = {
  workflow: "Workflows",
  history: "Run history",
  settings: "Connections",
  code: "Workflow definition",
  space: "Workspace",
  add: "Add card",
  segment: "Insert a step",
  new: "New workflow",
};
export function Dialogs({
  panel,
  library: l,
  spec,
  workspace,
  call,
  close,
  choose,
  show,
  restore,
  create,
  changeSpace,
  insert,
  refresh,
}: {
  panel: Panel;
  library: Library;
  spec: Spec;
  workspace: string;
  call: Call;
  close: () => void;
  choose: (s: Spec, draft?: boolean) => void;
  show: (p: Panel) => void;
  restore: (r: Run) => void;
  create: (name: string) => void;
  changeSpace: (s: string) => void;
  insert: () => void;
  refresh: () => Promise<void>;
}) {
  const [name, rename] = useState(""),
    [error, setError] = useState(""),
    [imported, stage] = useState<Spec>();
  const key = useRef<HTMLInputElement>(null);
  async function guard(fn: () => Promise<void>) {
    try {
      setError("");
      await fn();
    } catch (e) {
      setError(message(e));
    }
  }
  function action(
    text: string,
    hint: string,
    onClick: () => void,
    Icon = Workflow,
  ) {
    return (
      <button key={hint + text} className="option" onClick={onClick}>
        <span className="icon">
          <Icon />
        </span>
        <span>
          <b>{text}</b>
          <small>{hint}</small>
        </span>
        <ChevronRight />
      </button>
    );
  }
  return (
    <Modal title={titles[panel]} close={close}>
      <div className="dialogbody">
        {error && (
          <p role="alert" className="warning">
            {error}
          </p>
        )}
        {panel === "space" && (
          <>
            {l.workspaces.map((w) =>
              action(
                w,
                w === workspace ? "Current workspace" : "Open local workspace",
                () => changeSpace(w),
                Building2,
              ),
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                changeSpace(name.trim());
              }}
            >
              <label>
                New workspace
                <input
                  pattern="[A-Za-z][A-Za-z0-9 _\x2d]*"
                  maxLength={41}
                  required
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <button className="primary">Create workspace</button>
            </form>
          </>
        )}
        {panel === "workflow" && (
          <>
            {action(
              "New workflow",
              "Start on an empty canvas",
              () => show("new"),
              Plus,
            )}
            {last(l.specs).map((s) =>
              action(
                s.name,
                "v" +
                  s.revision +
                  " · " +
                  s.destination +
                  " · " +
                  s.market.codes.join(", "),
                () => choose(s),
              ),
            )}
            <hr />
            <a
              className="wide"
              target="_blank"
              rel="noreferrer"
              href="http://127.0.0.1:4167/#GTM%20map/00"
            >
              <GitBranch /> Systems Lab · Strategy map <ChevronRight />
            </a>
            {action(
              "Import a workflow",
              "Open a portable JSON definition",
              () => show("code"),
              Upload,
            )}
          </>
        )}
        {panel === "new" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create(name.trim());
            }}
          >
            <label>
              Workflow name
              <input
                required
                maxLength={80}
                autoFocus
                placeholder="UK company discovery"
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <button className="primary" disabled={!name.trim()}>
              Create workflow
            </button>
          </form>
        )}
        {panel === "add" && (
          <>
            {action(
              "Discover companies",
              "Find UK accounts from Companies House or a CSV.",
              () => choose(fresh(starter(), spec.name), true),
              Building2,
            )}
            {last(l.specs).length > 0 && (
              <>
                <h3>Reuse a saved workflow</h3>
                {last(l.specs).map((s) =>
                  action(
                    s.name,
                    "Copy v" + s.child.revision + " · " + s.destination,
                    () => choose(fresh(s, spec.name), true),
                    GitBranch,
                  ),
                )}
              </>
            )}
          </>
        )}
        {panel === "segment" && (
          <>
            {action(
              "Filter segment",
              "Evaluate a condition before saving. Missing evidence goes to review.",
              insert,
              GitBranch,
            )}
            <p>
              Only steps compatible with verified accounts are available here.
            </p>
          </>
        )}
        {panel === "history" && (
          <>
            {!l.runs.length && (
              <p>
                No runs yet. Run a market to see its saved inputs, decisions and
                trace.
              </p>
            )}
            {l.runs.map((r) =>
              action(
                "#" + r.id + " · " + r.spec.name + " · v" + r.spec.revision,
                stamp(r.created) +
                  " · " +
                  r.status +
                  " · " +
                  total(r) +
                  " matched",
                () => restore(r),
                Folder,
              ),
            )}
          </>
        )}
        {panel === "code" && (
          <>
            <p>
              Definitions include market rules, tool permissions and workflow
              steps. Company rows and credentials stay outside the file.
            </p>
            <div className="line">
              <button
                className="secondary"
                onClick={() =>
                  guard(async () =>
                    download("discover-companies-v1", validate(spec)),
                  )
                }
              >
                <Download />
                Definition
              </button>
              <button
                className="secondary"
                onClick={() =>
                  guard(async () =>
                    download("workflow.schema", await call("schema")),
                  )
                }
              >
                <Download />
                Schema
              </button>
            </div>
            <details>
              <summary>View JSON</summary>
              <pre>{JSON.stringify(spec, null, 2)}</pre>
            </details>
            <label>
              Import definition
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  stage(undefined);
                  if (f)
                    void guard(async () => {
                      if (f.size > 150000)
                        throw Error("Use a workflow under 150 KB.");
                      stage(validate(JSON.parse(await f.text())));
                    });
                }}
              />
            </label>
            {imported && (
              <div className="info">
                <b>{imported.name}</b>
                <p>
                  {imported.tools.join(" · ")} → {imported.destination} ·{" "}
                  {l.lists.some((k) => k.name === imported.destination)
                    ? "existing list"
                    : "new list"}
                </p>
                <button
                  className="primary"
                  onClick={() => choose(fresh(imported, imported.name), true)}
                >
                  Open as new draft
                </button>
              </div>
            )}
            <h3>Saved revisions</h3>
            {l.specs
              .filter((s) => s.id === spec.id)
              .map((s) =>
                action(
                  s.name,
                  "v" +
                    s.revision +
                    " · " +
                    s.market.codes.join(", ") +
                    " · Open as copy",
                  () => choose(fresh(s, s.name + " copy"), true),
                ),
              )}
          </>
        )}
        {panel === "settings" && (
          <>
            <h3>Companies House</h3>
            <p>
              Read the UK register. The key stays in this local server’s memory
              for {workspace}. A preview or run requires separate permission.
            </p>
            {l.connected ? (
              <button
                className="secondary"
                onClick={() =>
                  guard(async () => {
                    await call("disconnect");
                    await refresh();
                  })
                }
              >
                Disconnect and pause reads
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void guard(async () => {
                    const secret = key.current!.value;
                    key.current!.value = "";
                    await call("connect", { secret });
                    await refresh();
                  });
                }}
              >
                <label>
                  API key
                  <input
                    ref={key}
                    type="password"
                    minLength={8}
                    autoComplete="off"
                    required
                    placeholder="Session only"
                  />
                </label>
                <button className="secondary">Connect locally</button>
              </form>
            )}
            <h3>CSV file</h3>
            <p>
              Ready · local read only. Run commits the selected rows after
              validation.
            </p>
            <h3>Ask Eve</h3>
            {l.model ? (
              <p>
                {l.model} · Gateway access configured. Requests require separate
                confirmation. Prices and actual usage are unverified.
              </p>
            ) : (
              <>
                <p>
                  No authorized model in this workspace. Inspect evidence,
                  review rows and compare sectors locally without sharing
                  company data.
                </p>
                <small>
                  To connect Eve, configure the optional local analyst and an
                  authorized gateway model as described in the project README.
                </small>
              </>
            )}
            <details>
              <summary>Workspace permissions</summary>
              <p>
                CSV read · Registry search with approval · Local preview ·
                Commit on Run · Read account evidence and aggregates · No
                outbound actions
              </p>
            </details>
          </>
        )}
      </div>
    </Modal>
  );
}
