import { z } from "zod";
import type { FetchPage } from "./contract";
const address = z.object({
  locality: z.string().optional(),
  region: z.string().optional(),
  country: z.string().optional(),
});
const page = z.object({
  hits: z.int().nonnegative(),
  items: z.array(
    z.object({
      company_number: z.string().optional(),
      company_name: z.string().optional(),
      company_status: z.string().optional(),
      sic_codes: z.array(z.string()).optional(),
      registered_office_address: address.optional(),
    }),
  ),
});
const refused = (msg: string) =>
  Object.assign(new Error(msg), { retryable: false });
export function connector(
  secret: () => string | undefined,
  send: typeof fetch = fetch,
): FetchPage {
  return async (market, code, offset, limit) => {
    const token = secret();
    if (!token)
      throw refused(
        "Companies House is disconnected. Connect in Settings or choose a CSV.",
      );
    if (
      !market.codes.includes(code) ||
      limit > 100 ||
      limit < 1 ||
      offset < 0 ||
      offset >= 1000
    )
      throw refused("Outside the approved source scope.");
    const q = new URLSearchParams({
      sic_codes: code,
      start_index: String(offset),
      size: String(limit),
    });
    if (market.status !== "any") q.set("company_status", market.status);
    if (market.region) q.set("location", market.region);
    const url =
      "https://api.company-information.service.gov.uk/advanced-search/companies?" +
      q;
    const response = await send(url, {
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: "Basic " + Buffer.from(token + ":").toString("base64"),
      },
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 404) return { total: 0, rows: [] };
    if (
      response.status >= 400 &&
      response.status < 500 &&
      ![408, 429].includes(response.status)
    )
      throw refused(
        "Registry refused the request. Check the source connection.",
      );
    if (!response.ok)
      throw Error(
        "Registry returned " +
          response.status +
          ". Check the source connection.",
      );
    const batch = page.safeParse(await response.json());
    if (!batch.success || batch.data.items.length > limit)
      throw refused("Unexpected registry response. Review the source schema.");
    const observed_at = new Date().toISOString();
    return {
      total: batch.data.hits,
      rows: batch.data.items.map((i) => {
        const a = i.registered_office_address;
        return {
          company_name: i.company_name ?? "",
          registration_number: i.company_number ?? "",
          jurisdiction: "GB",
          status: i.company_status ?? "",
          industry_code: i.sic_codes?.join(";") ?? "",
          region: [a?.locality, a?.region, a?.country]
            .filter(Boolean)
            .join(", "),
          observed_at,
          source_ref: i.company_number
            ? "https://find-and-update.company-information.service.gov.uk/company/" +
              encodeURIComponent(i.company_number)
            : url,
        };
      }),
    };
  };
}
