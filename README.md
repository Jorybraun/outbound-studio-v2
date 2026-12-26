# Outbound Studio

**Ticket 01 · Discover companies** is a local workspace for testing a target market. Choose a source, inspect the matches, change one rule and check which companies move. Being in scope says nothing yet about hiring demand, permission to recruit or commercial outcomes.

## Open the canvas

In this installed project, run `npm start` from the repository root. The [example canvas](http://127.0.0.1:4196/?example=1) opens in Example lab. [Your workspace](http://127.0.0.1:4196/) starts with PIPEY and remembers the last workspace you picked. On this Mac you can also double-click **Start Outbound Studio.command**. It checks for the local server or starts it in Terminal, then opens the example. Use Control-C in that terminal to stop a server you started.

On a clean checkout, install Node 24 or later with node:sqlite, then run `npm ci --ignore-scripts`, `npm run build` and `npm start`. On this Mac prefix each finite build and verification command with `~/.codex/bin/codex-heavy`. Leave the persistent server unwrapped. Use 127.0.0.1 on the port in the link. This is a trusted single-user application bound to loopback, with same-origin checks. Workspaces separate files, not users. Do not expose the server on a network or run multiple servers against one data folder.

### A first experiment

1. In the example, inspect **Define market** and **Read source**. The ten fictional rows come from [example.csv](public/example.csv). Select **Preview** to check dispositions without committing. Open **Review**, then Limehouse Bank to see why its name is insufficient.
2. Close the sheet and choose **Run**. In **All leads** open a company, check the dated observation and follow its path. Two accounts share the same name. Check their different registration numbers. Use **Run checks** to reconcile processed rows, distinct companies and available evidence.
3. **Sector breakdown** counts distinct identities in the current view. Select a bar to inspect the rows. One company may belong to both industries. In Matched companies the chart uses all qualifying observations, including repeats. Saved list uses each member's latest accepted observation at that run.
4. Choose **Test a change** and keep only deep coal mines. Inspect the three companies that would leave scope. **Apply to draft** stages the proposed industry using the frozen CSV. On **Run**, choose the original run under **Compare to run**. The matched cohort shrinks from six to three, with all six still on the saved list. The comparison identifies matched accounts, not deletes. Use the same file and change a single variable for a controlled comparison.
5. **Run history** opens an earlier receipt. **Replay** advances through saved events. **Workflow definition** downloads the portable definition and its JSON Schema or loads a validated copy as a fresh draft. Import carries no records or credentials. The UI links to the earlier, separate Systems Lab strategy map when its local server is available. Studio does not depend on it.

### Use a different market

In your workspace choose **New workflow**, name it, select **Add card → Discover companies** and choose the source, market and destination. Save a version. To reuse a market, choose **New workflow → Add card** and copy a saved workflow. The new workflow owns an independent child definition. **Open workflow** shows the underlying steps. Choose the plus before Save companies to insert a filter. Edit its field, operator, all/any conditions and failure route. Unknowns go to review. Reorder or remove filters in Config. Annotations explain a deterministic step, only rules affect the output. A narrow display uses ordered cards and a full-screen inspector.

The allowed graph is deliberately limited to one level of account discovery, with required identity and evidence checks, optional filters and explicit review or stop exits. Arbitrary actions, freeform joins, scheduled jobs, hiring signals, qualification, autonomous software changes and sending outreach are outside this build. Analysis can propose keeping one existing industry on a complete multi-industry CSV. It cannot broaden a market, run a graph or save a revision.

### Data and limits

* [Blank CSV](public/blank.csv) uses UTF-8, keeps registration and SIC codes as text, and accepts an optional region. Use GB, a source reference and an ISO 8601 timestamp with a time zone. Separate multiple SIC codes with a semicolon. A company number is 8 digits, 2 letters and 6 digits, or 1 letter and 7 digits. Unsupported IDs go to review. Exact matches are not verification against the registry. Region is a substring match on the registered office. Region completeness varies. The app never infers work location.
* Up to 50,000 rows and 12 MiB of CSV are accepted per file, subject to the 16 MB JSON request cap. Preview reads at most 25 rows. A step commits up to 200 CSV records or one page of up to 100 registry records. Pause and stop preserve earlier commits. One job can be running or paused in a workspace. The UI polls for committed events. Closing a tab does not cancel a run. After restart, pending CSV jobs continue and registry jobs require reconnection.
* The supported header alias is company_number. When both number headers occur, explicitly select the correct one. Originals, mappings, reason and repair events are retained. To undo a mapping decision, correct the header or choose the original mapping and preview again. Replaying a receipt never changes membership. To reconsider an unresolved row, open its source and supply a reason. A correction is a separate one-row run. A hold closes the pending decision. Source rows preserve original dispositions.
* To try [Companies House advanced search](https://developer-specs.company-information.service.gov.uk/companies-house-public-data-api/reference/search/advanced-company-search), provide an authorized API key in **Connections**. Then select Companies House and permit reads for that scope. The key stays in server memory for that workspace until disconnect or restart. A supplied key has not been verified until a real request succeeds. Preview checks only the first industry. Runs fetch up to 1,000 results per SIC, with up to three attempts on transient failures. Partial coverage is explicit. Missing credentials leave local CSV available. [731 Companies House SIC codes](https://resources.companieshouse.gov.uk/sic/) are bundled in lib/sic.json. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
* Use separate lists for fictional and actual observations. Files with example: references are designated fixtures. Never label real records this way. The list and sector results describe the chosen source, query and observation dates. An empty response is not evidence of an empty market.

## Local data and backup

Runtime files are private and excluded from Git. By default, **.studio/PIPEY.sqlite** and **.studio/Example lab.sqlite** live inside this folder. OUTBOUND_DIR can select another directory before startup. The files contain unencrypted records, original CSV input, revisions, checkpoints, observations and review notes. Browser settings retain the selected workspace, theme and any filters you elect to save, including search text. Downloaded receipts include raw records. Handle backups and exports with the same care as the input.

Stop the local server, copy the entire .studio folder including any SQLite WAL and SHM companions to a private, dated location, then restart. For restore, stop the server, retain the current folder separately, and put a copy of the complete backup in its place. Open Run history and reconcile a receipt before relying on the restore. One file represents one workspace. The runner uses SQLite foreign keys, transactions, WAL, schema version 1, append-only records and per-run watermarks. Do not copy just the database during a run.

## Optional Eve analyst

The results sheet works without any model. Local controls can draw a chart, expose reasons and list unresolved rows. The separate [Eve](https://eve.dev/docs/guides/frontend/nextjs) package in analyst/ is optional. It is a permissioned intent selector. Only the operator's typed question and available industry codes and names are sent. Keep private data out of the question. The local server calculates all counts, looks up evidence and prepares proposed changes. It rejects unsupported output. The model gets no SQL, record feed, browser credentials, shell or write tools.

For a separately authorized integration, use Node 26 in analyst/, run npm ci there and configure an approved AI Gateway provider credential on the Eve server only. In both server environments supply matching OUTBOUND_EVE_MODEL (provider/model) and a private OUTBOUND_EVE_TOKEN of at least 32 characters. Supply OUTBOUND_EVE_WORKSPACE and set OUTBOUND_EVE_ALLOW to one-turn-per-confirmation only on Studio. Use a secret manager. Never paste keys into a definition. Build the sidecar with its local eve build command using the configured model. Start it with the local eve start command on host 127.0.0.1 and port 4198. Restart Studio. Verify the gateway's limits and pricing separately before authorizing any paid request. Studio requests one structured response per confirmation without an automatic client retry. It does not meter provider dollars or prove provider-side retry behavior. Leave it disabled if those controls are required. No provider session or billable request was tested in this delivery.

## Read and verify

- app/page.tsx connects the canvas, drawer and sheet. app/api/route.ts enforces local commands. lib/graph.ts defines schema and permitted transitions. lib/core/decide.ts determines each disposition. lib/core/batches.ts emits actual edge counts. lib/core/ledger.ts owns persistence. lib/analysis.ts computes distinct cohorts, comparisons, experiments and checks. lib/analyst.ts gates Eve. lib/registry.ts maps registry responses.
- With dependencies installed and 4197 free, run the commands below in order. The browser suite uses installed Chrome and an isolated temporary database. It records synthetic screenshots and portable files under test-results/local. A fresh Playwright run replaces this folder. The separate evidence/ directory holds the delivery report and artifacts and is excluded from Git.
- Inspect the first fixture and the independent expectations in tests/studio.test.ts. The second fixture lives in tests/fixtures. No real market precision or recall follows from these fixtures. For a live evaluation, freeze an authorized query and independent reference population at the same time. Blind-label samples of accepted and excluded rows by sector. Record disagreements, unknown coverage, misses and denominators. Report recall only against an identified population.

```sh
~/.codex/bin/codex-heavy npm run check
~/.codex/bin/codex-heavy npm test -- --reporter=verbose
~/.codex/bin/codex-heavy npm run build
~/.codex/bin/codex-heavy npm run browser
```
