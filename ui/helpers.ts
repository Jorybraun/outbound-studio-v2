import type { Decision, Row, Spec, Overview, Run } from "../lib/contract";
export type Library = Overview & {
  model?: string | null;
  connected: boolean;
  workspaces: string[];
};
export const blank: Library = {
  specs: [],
  runs: [],
  workspaces: ["PIPEY"],
  lists: [],
  connected: false,
};
export type Call = <T>(op: string, body?: object) => Promise<T>;
export const client =
  (workspace: string): Call =>
  async (op, body) => {
    let res;
    try {
      res = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, workspace, ...body }),
      });
    } catch {
      throw Error(
        "Lost the connection to Studio. Reopen the local launcher and retry.",
      );
    }
    const value = await res.json();
    if (!res.ok) throw Error(value.error);
    return value;
  };
export const label: Record<Decision, string> = {
  new: "New",
  updated: "Updated",
  unchanged: "Unchanged",
  outside: "Out of scope",
  review: "Review",
  duplicate: "Duplicate",
};
export const included = (r: Row) =>
  ["new", "updated", "unchanged"].includes(r.decision);
export const stamp = (d?: string) =>
  d && Number.isFinite(Date.parse(d))
    ? new Date(d).toLocaleString("en-GB", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Unknown";
export function download(name: string, data: unknown) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export const last = (specs: Spec[]) =>
  specs.filter(
    (s) => !specs.some((v) => v.id === s.id && v.revision > s.revision),
  );
export const total = (run: Run) =>
  run.counts.new + run.counts.updated + run.counts.unchanged;
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Check your inputs.";
export function fresh(spec: Spec, name: string) {
  const id = "flow_" + crypto.randomUUID().slice(0, 12);
  return {
    ...spec,
    name,
    id,
    revision: 0,
    child: { ...spec.child, id: id + "_steps", revision: 0 },
  };
}
