import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addEdge,
  addNode,
  createDependencyGraph,
  createDependencyGraphFromPhases,
  detectCycles,
  readyPhases,
  topologicalOrder,
  type DependencyEdge,
  type DependencyGraph,
  type PhaseId,
  type PhaseStatus,
} from '../src/index';

function phaseId(n: number): PhaseId {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as PhaseId;
}

const P1 = phaseId(1);
const P2 = phaseId(2);
const P3 = phaseId(3);
const P4 = phaseId(4);
const P5 = phaseId(5);

function graphOf(
  nodes: readonly { id: PhaseId; order: number }[],
  edges: readonly (readonly [PhaseId, PhaseId])[],
): DependencyGraph {
  let graph = createDependencyGraph(nodes);
  for (const [dependency, dependent] of edges) {
    const added = addEdge(graph, dependency, dependent);
    if (!added.ok) throw new Error('invalid test edge');
    graph = added.value;
  }
  return graph;
}

describe('dependency graph construction', () => {
  it('creates an empty graph by default', () => {
    const graph = createDependencyGraph();
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(Object.isFrozen(graph)).toBe(true);
    expect(Object.isFrozen(graph.nodes)).toBe(true);
  });

  it('sorts nodes by order and id and keeps the last duplicate', () => {
    const graph = createDependencyGraph([
      { id: P3, order: 2 },
      { id: P2, order: 1 },
      { id: P1, order: 1 },
      { id: P3, order: 0 },
    ]);
    expect(graph.nodes.map((node) => node.id)).toEqual([P3, P1, P2]);
    expect(graph.nodes.map((node) => node.order)).toEqual([0, 1, 1]);
    expect(Object.isFrozen(graph.nodes[0])).toBe(true);
  });

  it('adds and replaces nodes immutably', () => {
    const initial = createDependencyGraph([{ id: P1, order: 2 }]);
    const added = addNode(initial, { id: P2, order: 1 });
    expect(added.nodes.map((node) => node.id)).toEqual([P2, P1]);
    expect(initial.nodes.map((node) => node.id)).toEqual([P1]);
    const replaced = addNode(added, { id: P1, order: 0 });
    expect(replaced.nodes.map((node) => node.id)).toEqual([P1, P2]);
    expect(replaced.nodes[0]?.order).toBe(0);
    expect(Object.isFrozen(added)).toBe(true);
  });

  it('rejects edges that reference unknown nodes', () => {
    const graph = createDependencyGraph([{ id: P1, order: 0 }]);
    const missingDependency = addEdge(graph, P2, P1);
    expect(missingDependency.ok).toBe(false);
    if (!missingDependency.ok) expect(missingDependency.error.field).toBe('dependsOn');
    const missingDependent = addEdge(graph, P1, P2);
    expect(missingDependent.ok).toBe(false);
  });

  it('adds edges immutably and ignores duplicate edges', () => {
    const graph = createDependencyGraph([
      { id: P1, order: 0 },
      { id: P2, order: 1 },
    ]);
    const first = addEdge(graph, P1, P2);
    if (!first.ok) throw new Error('expected edge');
    expect(first.value.edges).toEqual([{ dependency: P1, dependent: P2 }]);
    expect(graph.edges).toEqual([]);
    expect(Object.isFrozen(first.value.edges)).toBe(true);
    const duplicate = addEdge(first.value, P1, P2);
    expect(duplicate.ok).toBe(true);
    if (duplicate.ok) expect(duplicate.value).toBe(first.value);
  });

  it('builds a graph from phase dependency inputs', () => {
    const graph = createDependencyGraphFromPhases([
      { id: P1, order: 0, dependsOn: [] },
      { id: P2, order: 1, dependsOn: [P1] },
      { id: P3, order: 2, dependsOn: [P1, P2] },
    ]);
    expect(graph.ok).toBe(true);
    if (graph.ok) {
      expect(graph.value.edges).toHaveLength(3);
      expect(topologicalOrder(graph.value)).toEqual({ ok: true, value: [P1, P2, P3] });
    }
    const broken = createDependencyGraphFromPhases([{ id: P1, order: 0, dependsOn: [P4] }]);
    expect(broken.ok).toBe(false);
  });
});

describe('topological ordering', () => {
  it('orders linear, diamond and disconnected graphs deterministically', () => {
    const linear = graphOf(
      [
        { id: P1, order: 1 },
        { id: P2, order: 2 },
        { id: P3, order: 3 },
      ],
      [
        [P1, P2],
        [P2, P3],
      ],
    );
    expect(topologicalOrder(linear)).toEqual({ ok: true, value: [P1, P2, P3] });

    const diamond = graphOf(
      [
        { id: P1, order: 0 },
        { id: P2, order: 2 },
        { id: P3, order: 1 },
        { id: P4, order: 3 },
      ],
      [
        [P1, P2],
        [P1, P3],
        [P2, P4],
        [P3, P4],
      ],
    );
    expect(topologicalOrder(diamond)).toEqual({ ok: true, value: [P1, P3, P2, P4] });

    const disconnected = graphOf(
      [
        { id: P3, order: 1 },
        { id: P2, order: 0 },
        { id: P1, order: 0 },
      ],
      [],
    );
    expect(topologicalOrder(disconnected)).toEqual({ ok: true, value: [P1, P2, P3] });
    expect(topologicalOrder(createDependencyGraph())).toEqual({ ok: true, value: [] });
  });

  it('honors dependencies even when order numbers disagree', () => {
    const graph = graphOf(
      [
        { id: P1, order: 10 },
        { id: P2, order: 0 },
      ],
      [[P1, P2]],
    );
    expect(topologicalOrder(graph)).toEqual({ ok: true, value: [P1, P2] });
  });

  it('returns deterministic cycle paths and fails topological order', () => {
    const selfLoop = graphOf([{ id: P1, order: 0 }], [[P1, P1]]);
    const selfCycle = detectCycles(selfLoop);
    expect(selfCycle).toEqual({
      ok: false,
      error: {
        code: 'dependency_cycle',
        message: `Dependency cycle detected: ${P1} -> ${P1}`,
        cycle: [P1, P1],
      },
    });
    expect(topologicalOrder(selfLoop).ok).toBe(false);

    const twoCycle = graphOf(
      [
        { id: P1, order: 0 },
        { id: P2, order: 1 },
      ],
      [
        [P1, P2],
        [P2, P1],
      ],
    );
    const cycle = detectCycles(twoCycle);
    expect(cycle.ok).toBe(false);
    if (!cycle.ok) {
      expect(cycle.error.cycle).toEqual([P1, P2, P1]);
      expect(cycle.error.code).toBe('dependency_cycle');
    }
    const topo = topologicalOrder(twoCycle);
    expect(topo.ok).toBe(false);
    if (!topo.ok) expect(topo.error.cycle).toEqual([P1, P2, P1]);

    const withCycleAndTail = graphOf(
      [
        { id: P1, order: 0 },
        { id: P2, order: 1 },
        { id: P3, order: 2 },
        { id: P4, order: 3 },
      ],
      [
        [P1, P2],
        [P2, P3],
        [P3, P2],
      ],
    );
    expect(detectCycles(withCycleAndTail).ok).toBe(false);
  });

  it('accepts acyclic graphs with shared and revisited nodes', () => {
    const graph = graphOf(
      [
        { id: P1, order: 0 },
        { id: P2, order: 1 },
        { id: P3, order: 2 },
        { id: P4, order: 3 },
      ],
      [
        [P1, P2],
        [P1, P3],
        [P2, P4],
        [P3, P4],
      ],
    );
    expect(detectCycles(graph)).toEqual({ ok: true, value: undefined });
  });
});

describe('ready phases', () => {
  it('returns claimable phases whose dependencies are all done, sorted by order', () => {
    const graph = graphOf(
      [
        { id: P1, order: 0 },
        { id: P2, order: 1 },
        { id: P3, order: 2 },
        { id: P4, order: 3 },
        { id: P5, order: 4 },
      ],
      [
        [P1, P2],
        [P1, P3],
        [P2, P4],
        [P3, P4],
      ],
    );
    const statuses = new Map<PhaseId, PhaseStatus>([
      [P1, 'done'],
      [P2, 'published'],
      [P3, 'abandoned'],
      [P4, 'published'],
      [P5, 'draft'],
    ]);
    expect(readyPhases(graph, statuses)).toEqual([P2, P3]);
  });

  it('excludes phases with unmet dependencies, blocked states or missing statuses', () => {
    const graph = graphOf(
      [
        { id: P1, order: 0 },
        { id: P2, order: 1 },
        { id: P3, order: 2 },
      ],
      [[P1, P2]],
    );
    const statuses = new Map<PhaseId, PhaseStatus>([
      [P1, 'in_progress'],
      [P2, 'published'],
      [P3, 'blocked'],
    ]);
    expect(readyPhases(graph, statuses)).toEqual([]);
    const missing = new Map<PhaseId, PhaseStatus>([[P1, 'published']]);
    expect(readyPhases(graph, missing)).toEqual([P1]);
  });
});

interface ArbitraryGraph {
  readonly nodes: readonly { id: PhaseId; order: number }[];
  readonly edges: readonly DependencyEdge[];
}

const nodeCountArb = fc.integer({ min: 0, max: 8 });
const graphArb: fc.Arbitrary<ArbitraryGraph> = nodeCountArb.chain((count) => {
  const ids = Array.from({ length: count }, (_, index) => phaseId(index + 1));
  const nodesArb = fc.array(fc.integer({ min: 0, max: 5 }), {
    minLength: count,
    maxLength: count,
  });
  const edgesArb =
    count === 0
      ? fc.constant([] as DependencyEdge[])
      : fc.array(
          fc.tuple(fc.constantFrom(...ids), fc.constantFrom(...ids)).map(([dependency, dependent]) => ({
            dependency,
            dependent,
          })),
          { maxLength: 12 },
        );
  return fc.tuple(nodesArb, edgesArb).map(([orders, edges]) => ({
    nodes: ids.map((id, index) => ({ id, order: orders[index] ?? 0 })),
    edges: [...new Map(edges.map((edge) => [`${edge.dependency}:${edge.dependent}`, edge])).values()],
  }));
});

function buildGraph(arbitrary: ArbitraryGraph): DependencyGraph {
  const nodes = createDependencyGraph(arbitrary.nodes);
  let graph = nodes;
  for (const edge of arbitrary.edges) {
    const added = addEdge(graph, edge.dependency, edge.dependent);
    if (!added.ok) throw new Error('unexpected edge failure');
    graph = added.value;
  }
  return graph;
}

describe('dependency graph properties', () => {
  it('cycle detection agrees with topological ordering and returns valid cycle paths', async () => {
    await fc.assert(
      fc.property(graphArb, (arbitrary) => {
        const graph = buildGraph(arbitrary);
        const cycle = detectCycles(graph);
        const topo = topologicalOrder(graph);
        expect(cycle.ok).toBe(topo.ok);
        if (!topo.ok) {
          expect(topo.error.code).toBe('dependency_cycle');
          expect(cycle.ok).toBe(false);
          if (!cycle.ok) {
            const path = cycle.error.cycle;
            expect(path.length).toBeGreaterThanOrEqual(2);
            expect(path[0]).toBe(path[path.length - 1]);
            for (let index = 0; index < path.length - 1; index += 1) {
              const from = path[index];
              const to = path[index + 1];
              expect(graph.edges.some((edge) => edge.dependency === from && edge.dependent === to)).toBe(
                true,
              );
            }
          }
        } else {
          const order = topo.value;
          expect(order).toHaveLength(graph.nodes.length);
          expect(new Set(order).size).toBe(graph.nodes.length);
          const positions = new Map(order.map((id, index) => [id, index]));
          for (const edge of graph.edges) {
            expect(positions.get(edge.dependency)).toBeLessThan(positions.get(edge.dependent) ?? -1);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('never accepts a self-loop', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 0, max: 5 }), (n, order) => {
        const id = phaseId(n);
        const graph = graphOf([{ id, order }], [[id, id]]);
        const result = detectCycles(graph);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.cycle).toEqual([id, id]);
        expect(topologicalOrder(graph).ok).toBe(false);
      }),
      { numRuns: 50 },
    );
  });

  it('property: ready phases always have claimable status and done dependencies', async () => {
    const statusArb = fc.constantFrom<PhaseStatus>(
      'draft',
      'published',
      'claimed',
      'in_review',
      'done',
      'blocked',
      'abandoned',
    );
    await fc.assert(
      fc.property(
        graphArb,
        fc.array(statusArb, { minLength: 8, maxLength: 8 }),
        (arbitrary, statusValues) => {
          const graph = buildGraph(arbitrary);
          const statuses = new Map<PhaseId, PhaseStatus>();
          graph.nodes.forEach((node, index) => statuses.set(node.id, statusValues[index] ?? 'draft'));
          const ready = readyPhases(graph, statuses);
          for (const id of ready) {
            const status = statuses.get(id);
            expect(status === 'published' || status === 'abandoned').toBe(true);
            const depsDone = graph.edges
              .filter((edge) => edge.dependent === id)
              .every((edge) => statuses.get(edge.dependency) === 'done');
            expect(depsDone).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
