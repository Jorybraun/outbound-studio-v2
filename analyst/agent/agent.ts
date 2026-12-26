import { defineAgent } from "eve";
// The sidecar must have a separately authorized paid gateway model. No fallback.
const model = process.env.OUTBOUND_EVE_MODEL;
if (!model || !/^[a-z0-9-]+\/[A-Za-z0-9._-]+$/.test(model))
  throw Error("Set OUTBOUND_EVE_MODEL to the authorized AI Gateway model ID.");
export default defineAgent({
  model,
  defaultTools: false,
  limits: {
    sessionUsage: {
      limit: ({ total }) => total.inputTokens > 0 || total.outputTokens > 0,
      onExceed: "fail",
    },
    sessionTimeoutMs: 60000,
  },
});
