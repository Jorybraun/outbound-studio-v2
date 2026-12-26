import { eveChannel } from "eve/channels/eve";
import type { AuthFn } from "eve/channels/auth";
import { timingSafeEqual } from "node:crypto";
const studio: AuthFn<Request> = async (request) => {
  const key = process.env.OUTBOUND_EVE_TOKEN;
  if (!key || key.length < 32) return null;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + key);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return null;
  return {
    attributes: {},
    authenticator: "outbound",
    principalId: "analyst",
    principalType: "user",
  };
};
export default eveChannel({ auth: [studio] });
