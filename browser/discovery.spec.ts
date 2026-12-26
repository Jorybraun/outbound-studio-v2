import { test, expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
const dir = mkdtempSync(join(tmpdir(), "outbound-check-"));
let server: ChildProcess;
test.beforeAll(async () => {
  mkdirSync("test-results/local", { recursive: true });
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "4197",
    ],
    {
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", OUTBOUND_DIR: dir },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  await Promise.race([
    new Promise((r) =>
      server.stdout!.on("data", (d) => {
        if (/ready in/i.test(d.toString())) r(1);
      }),
    ),
    once(server, "exit").then(() => {
      throw Error("Test server could not start");
    }),
  ]);
});
test.afterAll(async () => {
  if (server?.exitCode === null) {
    const done = once(server, "exit");
    server.kill("SIGTERM");
    await done;
  }
  rmSync(dir, { recursive: true, force: true });
});
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const snap = (p: Page, id: string) =>
  p.screenshot({ path: "test-results/local/" + id + ".png" });
test.beforeEach(async ({ page: p }) => {
  await p.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
  p.on("pageerror", (e) => console.error(e.message));
});
test("open example, preview, inspect review, run, reload, compare and replay", async ({
  page: p,
}) => {
  await p.goto("/?example=1");
  await expect(button(p, "Define market")).toBeVisible();
  await expect(p.locator(".react-flow__edge-path").first()).toHaveAttribute(
    "d",
    / L /,
  );
  await snap(p, "workflow");
  await button(p, "Workflow definition").click();
  for (const [name, path] of [
    ["Definition", "discover-companies.json"],
    ["Schema", "workflow.schema.json"],
  ]) {
    const downloaded = p.waitForEvent("download");
    await button(p, name).click();
    await (await downloaded).saveAs("test-results/local/" + path);
  }
  await p.keyboard.press("Escape");
  await button(p, "Toggle theme").click();
  await expect(button(p, "Preview")).toHaveCSS(
    "background-color",
    "rgb(22, 22, 22)",
  );
  await expect(button(p, "Run")).toHaveCSS(
    "background-color",
    "rgb(247, 246, 242)",
  );
  await snap(p, "dark");
  await button(p, "Toggle theme").click();
  await button(p, "Preview").click();
  await expect(p.getByRole("dialog")).toContainText("10 sampled of 10");
  await snap(p, "preview");
  await p.locator(".metrics button").filter({ hasText: "Review" }).click();
  await expect(p.locator("tbody tr")).toHaveCount(2);
  await button(p, "Limehouse Bank").click();
  await expect(p.getByRole("dialog")).toContainText("Names alone");
  await p.keyboard.press("Escape");
  await button(p, "Run").press("Enter");
  await expect(p.locator(".floatleft")).toContainText("complete");
  await expect(p.locator(".floatright")).toContainText("All leads · 6");
  await expect(p.locator(".graph .tile[data-id=review]")).toHaveCSS(
    "height",
    await p
      .locator(".graph .tile[data-id=save]")
      .evaluate((el) => getComputedStyle(el).height),
  );
  await snap(p, "trace");
  await p.locator(".floatright").getByText("All leads · 6").click();
  await expect(p.locator("tbody tr")).toHaveCount(6);
  await button(p, "Sector breakdown").click();
  await expect(p.locator(".chart")).toContainText("6 total");
  await p.locator(".chart button").filter({ hasText: "Banks" }).click();
  await expect(p.locator("tbody tr")).toHaveCount(3);
  await button(p, "Clear").click();
  const dl = p.waitForEvent("download");
  await button(p, "Receipt").click();
  await (await dl).saveAs("test-results/local/receipt.json");
  await button(p, "Test a change").click();
  await p.getByLabel("Proposed industry").selectOption("05101");
  await expect(p.locator(".sheetbody")).toContainText(
    "6 → 3 matching companies",
  );
  await expect(p.locator(".sheetbody")).toContainText(
    "3 companies would leave scope",
  );
  await snap(p, "experiment");
  await button(p, "Apply to draft").click();
  await expect(p.locator(".drawer")).toContainText("Unsaved changes");
  await p.reload();
  await expect(p.locator(".floatright")).toContainText("All leads · 6");
  await button(p, "Define market").click();
  await button(p, "Remove Banks").click();
  await button(p, "Run").click();
  await expect(p.locator(".floatleft")).toContainText("complete");
  await p.locator(".floatright").getByText("All leads · 3").click();
  await p.getByLabel("Compare to run").selectOption({ index: 1 });
  await expect(p.locator(".diff")).toContainText("left · 3");
  await expect(p.locator(".diff")).toContainText("retained · 3");
  await snap(p, "changed");
  await p.locator(".modes button").filter({ hasText: "Saved list" }).click();
  await expect(p.locator("tbody tr")).toHaveCount(6);
  await p.keyboard.press("Escape");
  const operations: string[] = [];
  p.on("request", (r) => {
    if (r.method() === "POST") operations.push(r.postDataJSON().op);
  });
  await button(p, "Previous event").click();
  await button(p, "Replay").click();
  await expect(p.getByLabel("Trace timeline")).toHaveValue("7");
  expect(operations).toEqual([]);
});
test("create a card from an empty project, recover a bad header, edit nested condition, inspect export", async ({
  page: p,
}) => {
  await p.goto("/");
  await button(p, "Add card").press("Enter");
  await p.getByRole("button", { name: /Discover companies/ }).press("Enter");
  await p.locator("input[type=file]").setInputFiles({
    name: "broken.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("company_name,number\nExample,1"),
  });
  await button(p, "Preview").click();
  await expect(p.locator(".alert")).toContainText("registration_number");
  await snap(p, "mapping-error");
  await button(p, "Companies House").click();
  await expect(p.locator(".drawer")).toContainText("Disconnected");
  await button(p, "CSV file").click();
  await button(p, "Use fictional example").click();
  await p.locator(".drawer .open").press("Enter");
  await button(p, "Insert condition").click();
  await p.getByRole("button", { name: /Filter segment/ }).press("Enter");
  await p.getByLabel("Comparison value").fill("Durham");
  await button(p, "Save changes").click();
  await expect(button(p, "Save changes")).toBeDisabled();
  await button(p, "Workflow definition").click();
  const dl = p.waitForEvent("download");
  await button(p, "Definition").click();
  await (await dl).saveAs("test-results/local/discovery.json");
  await p.keyboard.press("Escape");
  await button(p, "Step").click();
  await expect(p.locator(".floatleft")).toContainText("complete");
  await p.locator(".floatright").getByText("All leads · 2").click();
  await expect(p.locator("tbody tr")).toHaveCount(2);
});
test("narrow ordered workflow, drawer and read-only trace", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("/?example=1");
  await expect(button(p, "Define market")).toBeVisible();
  if (!(await p.locator(".floatright").innerText()).includes("All leads")) {
    await button(p, "Run").click();
    await expect(p.locator(".floatleft")).toContainText("complete");
  }
  await button(p, "Toggle theme").click();
  await snap(p, "phone");
  await button(p, "Read source").press("Enter");
  await expect(p.locator(".drawer")).toBeVisible();
  await snap(p, "phone-drawer");
  await button(p, "Close drawer").press("Enter");
  await button(p, "Trace").press("Enter");
  await expect(p.locator(".event").first()).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});
test("step, pause and resume a 10,000-row market from the keyboard", async ({
  page: p,
}) => {
  test.setTimeout(75000);
  await p.goto("/");
  await p.locator(".space").press("Enter");
  await p.getByLabel("New workspace").fill("Load test");
  await button(p, "Create workspace").press("Enter");
  await button(p, "Add card").press("Enter");
  await p.getByRole("button", { name: /Discover companies/ }).press("Enter");
  const csv =
    readFileSync("public/blank.csv", "utf8").trimEnd() +
    "\n" +
    Array.from(
      { length: 10000 },
      (_, i) =>
        "Example " +
        i +
        ",GB," +
        (41000000 + i) +
        ",64191,active,example:" +
        i +
        ",2026-01-01T00:00:00Z,London",
    ).join("\n");
  await p.getByLabel("Choose a company CSV").setInputFiles({
    name: "load.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  const start = Date.now();
  await button(p, "Step").press("Enter");
  await expect(p.locator(".floatleft")).toContainText("paused");
  await expect(p.locator(".floatright")).toContainText("All leads · 200");
  await button(p, "Resume").press("Enter");
  await button(p, "Pause").press("Enter");
  await expect(p.locator(".floatleft")).toContainText("paused");
  await button(p, "Resume").press("Enter");
  await expect(p.locator(".floatleft")).toContainText("complete", {
    timeout: 45000,
  });
  const completed = Date.now();
  await p.locator(".floatright").getByText("All leads · 10000").press("Enter");
  await expect(p.locator("tbody tr")).toHaveCount(50, { timeout: 10000 });
  await expect(p.locator(".pager")).toContainText("of 10000");
  await expect(p.locator(".sheetbody")).toContainText("Rows reconciled");
  console.log(
    "10k browser, ms to commit incl. manual checkpoints",
    completed - start,
    "ms to first 50 rows",
    Date.now() - completed,
  );
  await snap(p, "ten-thousand");
});

test("restore a portable definition into another workspace and reproduce its cohort at a narrow viewport", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 720, height: 450 });
  await p.goto("/");
  await p.locator(".space").press("Enter");
  await p.getByLabel("New workspace").fill("Portable");
  await button(p, "Create workspace").press("Enter");
  await expect(button(p, "Add card")).toBeVisible();
  await button(p, "Workflow definition").press("Enter");
  const download = p.waitForEvent("download");
  await button(p, "Definition").press("Enter");
  const file = await (await download).path();
  await p.getByLabel("Import definition").setInputFiles(file);
  await button(p, "Open as new draft").press("Enter");
  await button(p, "Open workflow").first().press("Enter");
  await button(p, "Read source").press("Enter");
  await button(p, "Use fictional example").press("Enter");
  await button(p, "Close drawer").press("Enter");
  await button(p, "Toggle theme").press("Enter");
  await button(p, "Preview").press("Enter");
  await expect(p.getByRole("dialog")).toContainText("10 sampled of 10");
  await p.keyboard.press("Escape");
  await button(p, "Run").press("Enter");
  await expect(p.locator(".floatleft")).toContainText("complete");
  await p.locator(".floatright").getByText("All leads · 6").press("Enter");
  await expect(p.locator("tbody tr")).toHaveCount(6);
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    720,
  );
  await snap(p, "narrow-results");
});
