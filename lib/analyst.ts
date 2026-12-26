import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { z } from "zod";
import { narrow, metrics, select, type Slice } from "./analysis";
import { sic } from "./graph";
import type { Result } from "./contract";

export function authorizedModel(workspace: string) {
  const env = process.env;
  if (
    env.OUTBOUND_EVE_WORKSPACE !== workspace ||
    !env.OUTBOUND_EVE_TOKEN ||
    env.OUTBOUND_EVE_TOKEN.length < 32 ||
    env.OUTBOUND_EVE_ALLOW !== "one-turn-per-confirmation"
  )
    return null;
  const model = env.OUTBOUND_EVE_MODEL;
  return model && /^[a-z0-9-]+\/[A-Za-z0-9._-]+$/.test(model) ? model : null;
}
function infer(request: string) {
  return new Promise<unknown>((ok, fail) => {
    const child = execFile(
      process.execPath,
      [resolve("analyst/query.mjs")],
      {
        timeout: 25000,
        maxBuffer: 4096,
        encoding: "utf8",
        env: {
          NODE_ENV: "production",
          OUTBOUND_EVE_MODEL: process.env.OUTBOUND_EVE_MODEL,
          OUTBOUND_EVE_TOKEN: process.env.OUTBOUND_EVE_TOKEN,
        },
      },
      (error, output) => {
        try {
          if (error) throw error;
          ok(JSON.parse(output));
        } catch {
          fail(
            Error(
              "No valid answer from the configured Eve service. No automatic retry.",
            ),
          );
        }
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(request);
  });
}
const choice = z.strictObject({
  view: z.enum(["sectors", "review", "evidence", "narrow", "unsupported"]),
  sector: z.string().max(5),
  record: z.string().max(80),
});
export async function analyze(
  workspace: string,
  result: Result,
  scope: Slice,
  question: string,
  approved: boolean,
  choose = infer,
) {
  if (!approved || !authorizedModel(workspace))
    throw Error(
      "This analysis needs an authorized model and a one-time confirmation.",
    );
  const run = result.run;
  if (["running", "paused"].includes(run.status))
    throw Error("Wait for a completed run.");
  const options = Object.fromEntries(
    run.spec.market.codes.map((c) => [c, sic[c]]),
  );
  const plan = choice.safeParse(
    await choose(JSON.stringify({ question, options })),
  );
  if (!plan.success || plan.data.view === "unsupported")
    throw Error(
      "Ask for sector counts, a company inclusion reason or records needing review.",
    );
  const { sector, record, view } = plan.data;
  if (sector && !Object.hasOwn(options, sector))
    throw Error("That sector is outside the selected market.");
  const applied = { ...scope, sector: sector || scope.sector };
  if (view === "narrow") {
    const candidate = narrow(result, sector);
    return {
      view,
      scope,
      proposal: candidate.code,
      text: "Review the single-industry proposal on the entire saved input.",
    };
  }
  if (view === "sectors")
    return { view, scope: applied, chart: metrics(result, applied) };
  if (view === "review") {
    const review: Slice = { ...applied, view: "review", decision: "" };
    return {
      view,
      scope: review,
      text:
        select(result, review).length +
        " source rows still need review in run " +
        run.id +
        ". Open a row to see why.",
    };
  }
  const hits = select(result, applied)
    .filter(
      (r) =>
        !record ||
        r.data.registration_number === record ||
        r.data.company_name.toLowerCase() === record.toLowerCase(),
    )
    .slice(0, 2);
  if (hits.length !== 1)
    throw Error(
      "Select a single company or give its registration number in this view.",
    );
  const row = hits[0];
  return {
    view,
    scope: applied,
    text: "Run " + row.run + " · row " + row.row + " · " + row.reason,
    row,
  };
}
