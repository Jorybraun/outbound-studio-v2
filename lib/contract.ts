export type Operation =
  | "market"
  | "read"
  | "match"
  | "check"
  | "filter"
  | "save"
  | "review"
  | "stop";
export type Rule = {
  field:
    | "company_name"
    | "registration_number"
    | "region"
    | "industry_code"
    | "status"
    | "jurisdiction";
  op: "is" | "in" | "contains" | "present" | "gt" | "lt";
  value: string;
};
export type NodeSpec = {
  id: string;
  op: Operation;
  name: string;
  notes: string;
  next?: string;
  unknown?: string;
  fail?: string;
  mode?: "all" | "any";
  rules?: Rule[];
};
export type Market = {
  jurisdiction: "GB";
  region: string;
  codes: string[];
  status: "active" | "dissolved" | "liquidation" | "any";
};
export type Spec = {
  schemaVersion: 1;
  id: string;
  name: string;
  revision: number;
  market: Market;
  source: "csv" | "registry";
  destination: string;
  child: { id: string; revision: number; nodes: NodeSpec[] };
  limits: { attempts: 3; paidCalls: 0 };
  tools: string[];
};
export type Input = {
  csv?: string;
  filename?: string;
  mapping?: "registration_number" | "company_number";
  reuse?: number;
  permission?: boolean;
};
export type RecordData = {
  company_name: string;
  registration_number: string;
  industry_code: string;
  status: string;
  jurisdiction: string;
  region?: string;
  source_ref: string;
  observed_at: string;
};
export type Decision =
  | "new"
  | "updated"
  | "unchanged"
  | "duplicate"
  | "outside"
  | "review";
export type Row = {
  row: number;
  data: RecordData;
  raw: Record<string, string>;
  key: string;
  decision: Decision;
  reason: string;
  path: string[];
  before?: RecordData;
  firstSeen?: string;
  run: number;
  resolution?: string;
};
export type Page = { rows: RecordData[]; total: number };
export type FetchPage = (
  market: Market,
  code: string,
  offset: number,
  limit: number,
) => Promise<Page>;
export type RunStatus =
  | "running"
  | "paused"
  | "stopped"
  | "partial"
  | "complete"
  | "failed";
export type Trace = {
  seq: number;
  at: string;
  step: string;
  message: string;
  count: number;
  elapsed?: number;
  from?: Record<string, number>;
};
export type Coverage = {
  label: string;
  count: number;
  total: number | null;
  state: string;
  error?: string;
};
export type Run = {
  id: number;
  spec: Spec;
  status: RunStatus;
  created: string;
  source: string;
  signature: string;
  processed: number;
  counts: Record<Decision, number>;
  coverage: Coverage[];
  error?: string;
  repair?: string;
};
export type Overview = {
  specs: Spec[];
  runs: Run[];
  lists: { name: string; count: number }[];
};
export type Result = { run: Run; rows: Row[]; events: Trace[]; members: Row[] };
export type Preview = {
  rows: Row[];
  total: number;
  counts: Record<Decision, number>;
  coverage: Coverage[];
  repair?: string;
};
