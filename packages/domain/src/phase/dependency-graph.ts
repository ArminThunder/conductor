import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';
import type { PhaseId } from '../value-objects/ids';
import type { PhaseStatus } from '../value-objects/phase-status';
import { cycleError, type CycleError } from '../errors/domain-error';

export interface DependencyNode {
  readonly id: PhaseId;
  readonly order: number;
}

export interface DependencyEdge {
  readonly dependency: PhaseId;
  readonly dependent: PhaseId;
}

export interface DependencyGraph {
  readonly nodes: readonly DependencyNode[];
  readonly edges: readonly DependencyEdge[];
}

export interface PhaseDependencyInput {
  readonly id: PhaseId;
  readonly order: number;
  readonly dependsOn: readonly PhaseId[];
}

const WHITE = 0;
const GRAY = 1;
const BLACK = 2;

function compareNodes(a: DependencyNode, b: DependencyNode): number {
  if (a.order !== b.order) return a.order - b.order;
  return Number(a.id > b.id) - Number(a.id < b.id);
}

function hasNode(graph: DependencyGraph, id: PhaseId): boolean {
  return graph.nodes.some((node) => node.id === id);
}

function hasEdge(graph: DependencyGraph, dependency: PhaseId, dependent: PhaseId): boolean {
  return graph.edges.some((edge) => edge.dependency === dependency && edge.dependent === dependent);
}

export function createDependencyGraph(nodes: readonly DependencyNode[] = []): DependencyGraph {
  const unique = new Map<PhaseId, DependencyNode>();
  for (const node of nodes) unique.set(node.id, Object.freeze({ ...node }));
  const sorted = [...unique.values()].sort(compareNodes);
  return Object.freeze({ nodes: Object.freeze(sorted), edges: Object.freeze([]) });
}

export function addNode(graph: DependencyGraph, node: DependencyNode): DependencyGraph {
  const nodes = graph.nodes.filter((existing) => existing.id !== node.id);
  nodes.push(Object.freeze({ ...node }));
  return Object.freeze({ nodes: Object.freeze(nodes.sort(compareNodes)), edges: graph.edges });
}

export function addEdge(
  graph: DependencyGraph,
  dependency: PhaseId,
  dependent: PhaseId,
): Result<DependencyGraph, ValidationError> {
  if (!hasNode(graph, dependency) || !hasNode(graph, dependent)) {
    return err(validationError('dependsOn', 'Dependency edge references an unknown phase'));
  }
  if (hasEdge(graph, dependency, dependent)) return ok(graph);
  const edge = Object.freeze({ dependency, dependent });
  return ok(
    Object.freeze({
      nodes: graph.nodes,
      edges: Object.freeze([...graph.edges, edge]),
    }),
  );
}

export function createDependencyGraphFromPhases(
  phases: readonly PhaseDependencyInput[],
): Result<DependencyGraph, ValidationError> {
  const nodes = phases.map((phase) => ({ id: phase.id, order: phase.order }));
  let graph = createDependencyGraph(nodes);
  for (const phase of phases) {
    for (const dependency of phase.dependsOn) {
      const added = addEdge(graph, dependency, phase.id);
      if (!added.ok) return added;
      graph = added.value;
    }
  }
  return ok(graph);
}

function dependentsOf(graph: DependencyGraph, id: PhaseId): readonly PhaseId[] {
  return graph.edges
    .filter((edge) => edge.dependency === id)
    .map((edge) => edge.dependent)
    .sort((a, b) => Number(a > b) - Number(a < b));
}

function visitNode(
  graph: DependencyGraph,
  id: PhaseId,
  color: Map<PhaseId, number>,
  path: PhaseId[],
): readonly PhaseId[] {
  color.set(id, GRAY);
  path.push(id);
  for (const next of dependentsOf(graph, id)) {
    const nextColor = color.get(next) ?? WHITE;
    if (nextColor === GRAY) {
      return Object.freeze([...path.slice(path.indexOf(next)), next]);
    }
    if (nextColor === WHITE) {
      const cycle = visitNode(graph, next, color, path);
      if (cycle.length > 0) return cycle;
    }
  }
  path.pop();
  color.set(id, BLACK);
  return [];
}

function findCycle(graph: DependencyGraph): readonly PhaseId[] {
  const color = new Map<PhaseId, number>();
  const path: PhaseId[] = [];
  for (const node of graph.nodes) {
    if ((color.get(node.id) ?? WHITE) !== WHITE) continue;
    const cycle = visitNode(graph, node.id, color, path);
    if (cycle.length > 0) return cycle;
  }
  return [];
}

export function detectCycles(graph: DependencyGraph): Result<void, CycleError> {
  const cycle = findCycle(graph);
  if (cycle.length === 0) return ok(undefined);
  return err(cycleError(cycle));
}

function hasUnresolvedDependency(
  graph: DependencyGraph,
  id: PhaseId,
  remaining: ReadonlySet<PhaseId>,
): boolean {
  return graph.edges.some((edge) => edge.dependent === id && remaining.has(edge.dependency));
}

function pickNextReady(graph: DependencyGraph, remaining: ReadonlySet<PhaseId>): DependencyNode | undefined {
  return graph.nodes.find(
    (node) => remaining.has(node.id) && !hasUnresolvedDependency(graph, node.id, remaining),
  );
}

export function topologicalOrder(graph: DependencyGraph): Result<readonly PhaseId[], CycleError> {
  const remaining = new Set(graph.nodes.map((node) => node.id));
  const ordered: PhaseId[] = [];
  while (remaining.size > 0) {
    const next = pickNextReady(graph, remaining);
    if (next === undefined) return err(cycleError(findCycle(graph)));
    remaining.delete(next.id);
    ordered.push(next.id);
  }
  return ok(Object.freeze(ordered));
}

function dependenciesAreDone(
  graph: DependencyGraph,
  id: PhaseId,
  statuses: ReadonlyMap<PhaseId, PhaseStatus>,
): boolean {
  return graph.edges
    .filter((edge) => edge.dependent === id)
    .every((edge) => statuses.get(edge.dependency) === 'done');
}

function isClaimableStatus(status: PhaseStatus | undefined): boolean {
  return status === 'published' || status === 'abandoned';
}

export function readyPhases(
  graph: DependencyGraph,
  statuses: ReadonlyMap<PhaseId, PhaseStatus>,
): readonly PhaseId[] {
  return graph.nodes
    .filter(
      (node) => isClaimableStatus(statuses.get(node.id)) && dependenciesAreDone(graph, node.id, statuses),
    )
    .map((node) => node.id);
}
