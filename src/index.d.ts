/** JSON data accepted by recordings and tool arguments. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = { [key: string]: JsonValue }

export interface Peer {
  name: string
  version: string
  [key: string]: unknown
}

export interface ToolDefinition {
  name: string
  description?: string
  inputSchema: { type: 'object'; [key: string]: unknown }
  [key: string]: unknown
}

export type ContentBlock =
  | { type: 'text'; text: string; [key: string]: unknown }
  | { type: string; [key: string]: unknown }

export interface ToolResult {
  content: ContentBlock[]
  structuredContent?: JsonObject
  isError?: boolean
  [key: string]: unknown
}

export interface ToolError {
  code: number
  message: string
  [key: string]: unknown
}

export interface Correlation {
  conversationId?: string
  toolCallId?: string
}

export type Outcome =
  | { result: ToolResult; error?: never }
  | { error: ToolError; result?: never }

export type RecordedCall = {
  id: string
  name: string
  args: JsonObject
  startMs: number
  durationMs: number
  /** Original recording offset for an attempt appended by extendFixture. */
  sourceStartMs?: number
  edited?: boolean
  correlation?: Correlation
  [key: string]: unknown
} & Outcome

/** Saved results supplied by the author. All positions are zero-based indices in calls. */
export interface DecisionEvidence {
  version: 1
  changed: number[]
  trials: Array<{ indices: number[]; calls: number; outcome: 'baseline' | 'target' | 'other' }>
}

/** A JSON Pointer relative to the call's { result } or { error } envelope. */
export interface ResponseFieldEdit {
  id: string
  path: string
  op: 'add' | 'remove' | 'replace'
}

export interface FieldEvidence {
  version: 1
  candidates: number
  trials: number
  edits: ResponseFieldEdit[]
}

export interface Recording {
  format: 'spool/1'
  createdAt: string
  client: Peer
  server: Peer
  tools: ToolDefinition[]
  calls: RecordedCall[]
  redactions: number
  decisionEvidence?: DecisionEvidence
  fieldEvidence?: FieldEvidence
  [key: string]: unknown
}

export type CallTool = (name: string, args?: JsonObject) => Promise<ToolResult>
export interface TrialCall {
  name: string
  matched: boolean
  failed: boolean
}
export interface TrialResult<T> {
  decision: T
  calls: TrialCall[]
  remaining: number
}

/** Run a trusted callback using the recording's replay server. */
export function trial<T>(path: string | URL, agent: (callTool: CallTool) => T | PromiseLike<T>): Promise<TrialResult<Awaited<T>>>
export type DecisionLabel = string | number | boolean
export type DecisionPolicy = (callTool: CallTool) => DecisionLabel | PromiseLike<DecisionLabel>

export interface SuiteDecision {
  decision: DecisionLabel
  callIds: string[]
}
export type SuiteRun = SuiteDecision | { error: string; callIds: string[] }
export type SuiteCase = {
  name: string
  /** Fixture path as written in the manifest. */
  trace: string
  expect: DecisionLabel
  /** The baseline policy's expected label when its clean decision differs from the candidate's. */
  baselineExpect?: DecisionLabel
} & (
  | { status: 'passed' | 'failed'; candidate: SuiteDecision; baseline?: SuiteDecision }
  | { status: 'regressed' | 'fixed'; candidate: SuiteDecision; baseline: SuiteDecision }
  | { status: 'error'; error?: string; candidate?: SuiteRun; baseline?: SuiteRun }
)
export interface DecisionSuiteReport {
  format: 'spool-suite-report/1'
  ok: boolean
  summary: Record<SuiteCase['status'] | 'total', number>
  cases: SuiteCase[]
}
/** Compare each policy with the manifest's expectations using fresh, in-memory replays. */
export function runDecisionSuite(
  manifest: string | URL, policy: DecisionPolicy, options?: { baseline?: DecisionPolicy },
): Promise<DecisionSuiteReport>

export type InjectedFailure =
  | { result: ToolResult & { isError: true }; error?: never }
  | { error: ToolError; result?: never }
export interface FailureInjectionOptions {
  failure?: InjectedFailure
  callId?: string
}
type InjectionRun = {
  /** Matched IDs in consumption order during this trial, including any fallback. */
  callIds: string[]
} & (
  | { status: 'recovered' | 'changed'; decision: DecisionLabel }
  | { status: 'error' | 'incomplete'; error: string }
)
export type InjectionTrial = {
  id: string
  name: string
  originallyFailed: boolean
} & InjectionRun
export type FailureInjectionReport = {
  format: 'spool-injection/1'
  failureKind: 'tool' | 'rpc'
  ok: boolean
  baseline: SuiteDecision
  summary: Record<InjectionTrial['status'] | 'total', number>
  trials: InjectionTrial[]
} & (
  | { firstFailureId: string; fixture: Recording }
  | { firstFailureId: null; fixture: null }
)
/** Fail each baseline-consumed attempt on its own replay. callId selects one such attempt. */
export function injectFailures(
  trace: Recording, policy: DecisionPolicy, options?: FailureInjectionOptions,
): Promise<FailureInjectionReport>

/** Unaffected means this policy took its clean path around the faulted attempt. */
export type RecoveryRun = InjectionRun | (SuiteDecision & { status: 'unaffected' })
export interface RecoveryComparisonTrial {
  id: string
  name: string
  originallyFailed: boolean
  status: 'preserved' | 'regressed' | 'improved' | 'persistent' | 'incomplete'
  baseline: RecoveryRun
  candidate: RecoveryRun
}
export type RecoveryComparisonReport = {
  format: 'spool-recovery-comparison/1'
  failureKind: 'tool' | 'rpc'
  /** Whether the two policies' clean decisions differ in value or type. */
  controlChanged: boolean
  ok: boolean
  baseline: SuiteDecision
  candidate: SuiteDecision
  trials: RecoveryComparisonTrial[]
  summary: Record<RecoveryComparisonTrial['status'] | 'total', number>
} & (
  | { firstRegressionId: string; fixture: Recording }
  | { firstRegressionId: null; fixture: null }
)
/** Fault the union of both control paths in recording order and confirm the first regression. */
export function compareFailureRecovery(
  trace: Recording, baselinePolicy: DecisionPolicy, candidatePolicy: DecisionPolicy, options?: FailureInjectionOptions,
): Promise<RecoveryComparisonReport>

export type Explanation<T extends DecisionLabel> = {
  before: T
  after: T
  changedIds: string[]
  sufficientIds: string[]
  trials: Array<{ ids: string[]; decision: T; calls: number }>
  runs: number
} & (
  | { status: 'found'; proof: Recording & { decisionEvidence: DecisionEvidence } }
  | { status: 'unchanged' | 'limit'; proof: null }
)
/** Supply a deterministic, side-effect-free callback. Each run gets fresh in-memory responses. */
export function explainDecision<T extends DecisionLabel>(
  original: Recording,
  reference: Recording,
  decide: (callTool: CallTool) => T | PromiseLike<T>,
  options?: { maxTrials?: number },
): Promise<Explanation<T>>
export type FieldExplanation<T extends DecisionLabel> = {
  before: T
  after: T
  candidates: ResponseFieldEdit[]
  sufficient: ResponseFieldEdit[]
  /** Each index points into candidates. */
  trials: Array<{ indices: number[]; calls: number; decision: T }>
  runs: number
} & (
  | { status: 'found'; proof: Recording & { fieldEvidence: FieldEvidence } }
  | { status: 'unchanged' | 'limit'; proof: null }
)
/** Try field edits by increasing set size, then confirm the first match on a fresh replay. */
export function pinpointDecision<T extends DecisionLabel>(
  original: Recording,
  reference: Recording,
  decide: (callTool: CallTool) => T | PromiseLike<T>,
  options?: { maxTrials?: number },
): Promise<FieldExplanation<T>>
export function readTrace(path: string | URL): Recording
export function parseTrace(text: string): Recording
/** Throws on invalid input and returns the validated value unchanged. */
export function validateTrace(trace: unknown): Recording
export function isolate(trace: Recording, call: RecordedCall): Recording
export function forkTrace(trace: Recording, id: string, replacement: Outcome): Recording

export interface ReplayMismatch {
  /** One-based position among requests issued to this replay. */
  requestNumber: number
  /** Present when diagnosing a second recording. */
  requestId?: string
  name: string
  arguments: JsonObject | null
  reason: 'unrecorded-tool' | 'invalid-arguments' | 'arguments' | 'exhausted'
  closest: {
    id: string
    arguments: JsonObject
    distance: number
    /** Up to eight differing JSON Pointers. An absent side has no value property. */
    differences: Array<{ path: string; requested?: JsonValue; recorded?: JsonValue }>
    usedIds: string[]
    remainingIds: string[]
    canRetry: boolean
  } | null
  /** All unconsumed fixture calls at the miss, in recording order. */
  remaining: Array<{ id: string; name: string }>
}
export interface Replay {
  /** An optional observer receives masked mismatch details locally. */
  call(name: string, args?: JsonObject, onMismatch?: (miss: ReplayMismatch) => void): Outcome
  remaining(): number
}
/** onMatch observes consumed recording IDs, including recorded RPC errors. */
export function createReplay(trace: Recording, onMatch?: (id: string) => void): Replay

export interface ReplayDiagnosis {
  format: 'spool-diagnosis/1'
  ok: boolean
  requestCount: number
  matchedIds: string[]
  firstMismatch: ReplayMismatch | null
  remaining: number
}
export interface ReplayRequest {
  name: string
  arguments?: JsonObject
  _meta?: JsonObject
  task?: JsonObject
}
/** Stop at the first request that cannot consume an exact recorded attempt. */
export function diagnoseReplay(
  fixture: Recording, attempted: Recording | ReadonlyArray<ReplayRequest>,
): ReplayDiagnosis

export interface ExtensionCall {
  sourceId: string
  fixtureId: string
  name: string
}
/** The first differing JSON Pointer in a shared attempt or advertised definition. */
export type ExtensionConflict =
  | ({ kind: 'outcome'; path: string } & ExtensionCall)
  | { kind: 'tool-definition'; name: string; path: string }
export type FixtureExtension = {
  format: 'spool-extension/1'
  baseCalls: number
  reused: ExtensionCall[]
  added: ExtensionCall[]
  addedTools: string[]
  conflicts: ExtensionConflict[]
} & (
  | { status: 'extended' | 'covered'; fixture: Recording }
  | { status: 'conflict'; fixture: null }
)
/** Extend FIFO queues and confirm both paths on fresh replays. Conflicts yield a preview only. */
export function extendFixture(base: Recording, incoming: Recording): FixtureExtension

export type DiffKind = 'same' | 'changed' | 'fixed' | 'regressed' | 'added' | 'removed'
export type DiffRow =
  | { before: number; after: number; kind: Exclude<DiffKind, 'added' | 'removed'>; argsChanged: boolean; outputChanged: boolean; durationDeltaMs: number }
  | { before: number; after: null; kind: 'removed'; argsChanged: false; outputChanged: false; durationDeltaMs: null }
  | { before: null; after: number; kind: 'added'; argsChanged: false; outputChanged: false; durationDeltaMs: null }
export interface TraceDiff {
  rows: DiffRow[]
  summary: Record<DiffKind, number> & { elapsedDeltaMs: number }
}
export function compareTraces(before: Recording, after: Recording): TraceDiff

export type OtlpAttribute = { key: string; value: { stringValue: string } | { boolValue: boolean } }
export interface OtlpSpan {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  kind: 1 | 3
  startTimeUnixNano: string
  endTimeUnixNano: string
  status: { code: 0 | 2 }
  attributes?: OtlpAttribute[]
}
export interface OtlpTraceRequest {
  resourceSpans: Array<{
    resource: { attributes: OtlpAttribute[] }
    scopeSpans: Array<{ scope: { name: string }; spans: OtlpSpan[] }>
  }>
}
export function toOtlp(trace: Recording): OtlpTraceRequest
