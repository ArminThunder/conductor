import type { Result } from '../result';
import type { ApplicationError } from '../errors';

export const AGENT_RUN_STATUSES = [
  'queued',
  'preparing',
  'running',
  'testing',
  'pushing',
  'completed',
  'failed',
  'cancelled',
] as const;

export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export type AgentTerminalStatus = 'completed' | 'failed' | 'cancelled';

export interface AgentRunSpec {
  readonly prompt: string;
  readonly phaseId: string;
  readonly phaseTitle: string;
  readonly phaseDocPath: string;
  readonly projectBriefExcerpt: string;
  readonly skillPath: string;
  readonly modelName: string;
  readonly identityEmail: string;
  readonly workspacePath: string;
  readonly timeoutMs: number;
  readonly envAllowlist: readonly string[];
  readonly maxTurns?: number;
}

export interface AgentPrepareResult {
  readonly runId: string;
  readonly promptFilePath: string;
}

export interface AgentOutputChunk {
  readonly stream: 'stdout' | 'stderr';
  readonly data: string;
  readonly sequence: number;
}

export interface AgentRunUsage {
  readonly agentMinutes: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly turns?: number;
}

export interface AgentRunResult {
  readonly runId: string;
  readonly status: AgentTerminalStatus;
  readonly exitCode: number;
  readonly promptFilePath: string;
  readonly usage: AgentRunUsage;
  readonly summary?: string;
  readonly branch?: string;
  readonly pullRequestUrl?: string;
}

export interface AgentRunCallbacks {
  readonly onOutput?: (chunk: AgentOutputChunk) => void;
  readonly onStatus?: (status: AgentRunStatus) => void;
  readonly onUsage?: (usage: AgentRunUsage) => void;
}

export interface AgentDetection {
  readonly available: boolean;
  readonly version?: string;
}

export interface AgentAdapterPort {
  detect(sandboxId: string): Promise<Result<AgentDetection, ApplicationError>>;
  prepare(sandboxId: string, runSpec: AgentRunSpec): Promise<Result<AgentPrepareResult, ApplicationError>>;
  run(
    sandboxId: string,
    runSpec: AgentRunSpec,
    callbacks?: AgentRunCallbacks,
  ): Promise<Result<AgentRunResult, ApplicationError>>;
  cancel(runId: string): Promise<Result<void, ApplicationError>>;
}
