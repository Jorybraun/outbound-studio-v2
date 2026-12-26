import { mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { Engine } from "./core";
import { connector } from "./registry";
import type { Run } from "./contract";
const folder = resolve(process.env.OUTBOUND_DIR || ".studio");
type Runtime = { engine: Engine; secret?: string; timer?: boolean };
const globalApp = globalThis as typeof globalThis & {
  __outbound?: Map<string, Runtime>;
};
const open = (globalApp.__outbound ??= new Map<string, Runtime>());
export const workspacePattern = /^[a-zA-Z][a-zA-Z0-9 _-]{0,40}$/;
export function spaces() {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return Array.from(
    new Set([
      "PIPEY",
      ...readdirSync(folder)
        .filter((s) => s.endsWith(".sqlite"))
        .map((s) => s.slice(0, -7))
        .filter((s) => workspacePattern.test(s)),
    ]),
  );
}
export function runtimeFor(space: string) {
  if (!workspacePattern.test(space))
    throw Error(
      "Use a workspace name with letters, numbers, spaces or hyphens.",
    );
  const existing = open.get(space);
  if (existing) return existing;
  const name = spaces().find((s) => s.toLowerCase() === space.toLowerCase());
  if (name && name !== space)
    throw Error("Use the existing workspace named " + name + ".");
  const app: Runtime = {
    engine: new Engine(
      resolve(folder, space + ".sqlite"),
      connector((): string | undefined => app.secret),
    ),
  };
  open.set(space, app);
  return app;
}
export function dispatch(app: Runtime) {
  if (app.timer) return;
  app.timer = true;
  const advance = async () => {
    let active: Run | undefined;
    try {
      for (const id of app.engine.pending()) {
        const { run } = app.engine.trace(id);
        if (run.spec.source === "registry" && !app.secret) {
          app.engine.control(id, "pause");
          continue;
        }
        active = await app.engine.tick(id);
      }
    } catch {
      console.error(
        "A batch was interrupted. Check the local database and retry from the saved cursor.",
      );
    } finally {
      app.timer = false;
      if (active?.status === "running" || app.engine.pending().length)
        dispatch(app);
    }
  };
  setTimeout(advance, 150);
}
export function restore() {
  for (const name of spaces()) dispatch(runtimeFor(name));
}
