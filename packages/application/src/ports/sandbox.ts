import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { CancellationSignal } from './llm';

export type SandboxImage = 'ubuntu-24.04' | 'ubuntu-22.04' | 'arch' | 'container';

export interface SandboxNetworkPolicy {
  readonly egress: boolean;
  readonly inbound: boolean;
}

export interface SandboxSpec {
  readonly image: SandboxImage;
  readonly cpus: number;
  readonly memoryMb: number;
  readonly diskMb: number;
  readonly workspacePath: string;
  readonly labels: Readonly<Record<string, string>>;
  readonly networkPolicy: SandboxNetworkPolicy;
}

export interface SandboxInfo {
  readonly id: string;
  readonly image: SandboxImage;
  readonly status: 'ready' | 'running' | 'stopped';
  readonly workspacePath: string;
  readonly labels: Readonly<Record<string, string>>;
}

export interface SandboxCapabilities {
  readonly runtime: 'wsl2' | 'container';
  readonly supportedImages: readonly SandboxImage[];
  readonly supportsSnapshots: boolean;
}

export interface SandboxExecOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly signal?: CancellationSignal;
}

export interface ExecChunk {
  readonly stream: 'stdout' | 'stderr';
  readonly data: string;
}

export interface ExecOutcome {
  readonly chunks: AsyncIterable<ExecChunk>;
  readonly completed: Promise<Result<{ readonly exitCode: number }, ApplicationError>>;
}

export interface SandboxSnapshot {
  readonly id: string;
  readonly sandboxId: string;
  readonly createdAt: string;
}

export interface SandboxHealth {
  readonly id: string;
  readonly healthy: boolean;
  readonly detail?: string;
}

export interface SandboxPort {
  capabilities(): Promise<Result<SandboxCapabilities, ApplicationError>>;
  prepare(spec: SandboxSpec): Promise<Result<SandboxInfo, ApplicationError>>;
  start(id: string): Promise<Result<SandboxInfo, ApplicationError>>;
  exec(
    id: string,
    command: readonly string[],
    options?: SandboxExecOptions,
  ): Promise<Result<ExecOutcome, ApplicationError>>;
  health(id: string): Promise<Result<SandboxHealth, ApplicationError>>;
  snapshot(id: string): Promise<Result<SandboxSnapshot, ApplicationError>>;
  restore(snapshotId: string): Promise<Result<SandboxInfo, ApplicationError>>;
  destroy(id: string): Promise<Result<void, ApplicationError>>;
  list(): Promise<Result<readonly SandboxInfo[], ApplicationError>>;
}
