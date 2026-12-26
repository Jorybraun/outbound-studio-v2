import { Client } from "eve/client";
import { z } from "zod";
const outputSchema = z.strictObject({
  view: z.enum(["sectors", "review", "evidence", "narrow", "unsupported"]),
  sector: z.string().max(5),
  record: z.string().max(80),
});
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
try {
  const client = new Client({
    baseUrl: "http://127.0.0.1:4198",
    auth: { bearer: process.env.OUTBOUND_EVE_TOKEN },
  });
  if ((await client.info()).agent.model.id !== process.env.OUTBOUND_EVE_MODEL)
    throw Error();
  const { delivery } = await client.sessions.create({
    message: Buffer.concat(chunks).toString(),
    outputSchema,
  });
  const { data } = await delivery.result();
  process.stdout.write(JSON.stringify(outputSchema.parse(data)));
} catch {
  process.exitCode = 1;
}
