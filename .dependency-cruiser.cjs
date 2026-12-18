module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies make Clean Architecture impossible to reason about.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'domain-is-pure',
      severity: 'error',
      comment: 'The domain layer must not import frameworks, Node APIs, databases, adapters or apps.',
      from: { path: '^packages/domain/src/' },
      to: { pathNot: '^packages/domain/src/' },
    },
    {
      name: 'application-depends-inward',
      severity: 'error',
      comment: 'Application code may depend only on domain and application code.',
      from: { path: '^packages/application/src/' },
      to: { pathNot: '^packages/(domain|application)/src/' },
    },
    {
      name: 'packages-never-import-apps',
      severity: 'error',
      comment: 'Reusable packages must never depend on application composition roots.',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'no-node-builtins-in-inner-layers',
      severity: 'error',
      comment: 'Inner layers stay portable: no Node built-ins in domain or application.',
      from: { path: '^packages/(domain|application)/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'no-external-npm-in-inner-layers',
      severity: 'error',
      comment: 'Inner layers own ports and pure logic; third-party packages live in adapters.',
      from: { path: '^packages/(domain|application)/src/' },
      to: { dependencyTypes: ['npm', 'npm-dev', 'npm-optional', 'npm-peer'] },
    },
  ],
  allowedSeverity: 'error',
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(test|dist|node_modules|coverage)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
