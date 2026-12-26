import { analyze, authorizedModel } from "../../lib/analyst";
import { metrics } from "../../lib/analysis";
import { z } from "zod";
import { dispatch, runtimeFor, spaces } from "../../lib/runtime";
import { validate, schema } from "../../lib/graph";
export const runtime = "nodejs";
const source = z.strictObject({
  csv: z.string().max(12582912).optional(),
  filename: z.string().max(255).optional(),
  mapping: z.enum(["registration_number", "company_number"]).optional(),
  permission: z.boolean().optional(),
  reuse: z.int().positive().optional(),
});
const value = z.string().max(2000);
const correction = z.strictObject({
  company_name: value,
  registration_number: value,
  jurisdiction: value,
  region: value.optional(),
  status: value,
  industry_code: value,
  observed_at: value,
  source_ref: value,
});
const scope = z.strictObject({
  view: z.enum(["rows", "matches", "list", "review"]),
  term: value,
  sector: value,
  decision: value,
});
const integer = z.int().positive();
function reply(obj: unknown, status = 200) {
  return Response.json(obj, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function POST(request: Request) {
  const host = request.headers.get("host");
  if (
    !host ||
    !/^127\.0\.0\.1:\d+$/.test(host) ||
    request.headers.get("origin") !== "http://" + host ||
    request.headers.get("content-type") !== "application/json" ||
    Number(request.headers.get("content-length") ?? Infinity) > 16000000
  )
    return reply({ error: "Invalid local request." }, 403);
  try {
    const data = await request.json();
    const app = runtimeFor(z.string().trim().parse(data.workspace)),
      db = app.engine;
    const id = () => integer.parse(data.id);
    switch (data.op) {
      case "list":
        return reply({
          ...db.list(),
          workspaces: spaces(),
          connected: !!app.secret,
          model: authorizedModel(data.workspace),
        });
      case "connect":
        app.secret = z.string().trim().min(8).max(512).parse(data.secret);
        return reply(true);
      case "disconnect":
        for (const id of db.pending())
          if (db.trace(id).run.spec.source === "registry")
            db.control(id, "pause");
        app.secret = undefined;
        return reply(true);
      case "schema":
        return reply(z.toJSONSchema(schema));
      case "save":
        return reply(db.save(validate(data.spec)));
      case "start":
      case "preview": {
        const spec = validate(data.spec),
          input = source.parse(data.input);
        if (spec.source === "registry" && (!input.permission || !app.secret))
          throw Error("Connect and allow this Companies House request first.");
        if (data.op === "preview") return reply(await db.preview(spec, input));
        const run = db.start(
          spec,
          input,
          z.boolean().parse(data.step),
          z.string().uuid().parse(data.nonce),
        );
        dispatch(app);
        return reply(run);
      }
      case "control": {
        const action = z
          .enum(["stop", "pause", "step", "resume", "retry"])
          .parse(data.action);
        if (
          !["stop", "pause"].includes(action) &&
          db.trace(id()).run.spec.source === "registry" &&
          (data.permission !== true || !app.secret)
        )
          throw Error("Reconnect and allow the source before continuing.");
        const run = db.control(id(), action);
        dispatch(app);
        return reply(run);
      }
      case "trace":
        return reply(db.trace(id()));
      case "ask":
        return reply(
          await analyze(
            data.workspace,
            db.result(id()),
            scope.parse(data.scope),
            z.string().trim().min(1).max(350).parse(data.question),
            data.approved === true,
          ),
        );
      case "metrics":
        return reply(metrics(db.result(id()), scope.parse(data.scope)));
      case "result":
        return reply(db.result(id()));
      case "history":
        return reply(db.history(id(), value.parse(data.key)));
      case "resolve":
        return reply(
          db.resolve(
            id(),
            z.int().nonnegative().parse(data.row),
            z.string().trim().min(1).max(500).parse(data.reason),
            correction.optional().parse(data.correction),
          ),
        );
      default:
        throw Error("Unknown operation.");
    }
  } catch (e) {
    return reply(
      {
        error:
          e instanceof z.ZodError
            ? "Invalid " +
              (e.issues[0].path.join(".") || "input") +
              ". Check required fields."
            : e instanceof Error && e.constructor === Error && !("code" in e)
              ? e.message
              : "Unable to complete this operation. Check the input and retry.",
      },
      400,
    );
  }
}
