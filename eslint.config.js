import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const WORKSPACE_PACKAGES = [
  'domain',
  'application',
  'contracts',
  'ai-engine',
  'gamification',
  'ui-kit',
  'testing',
];

const aliasEntries = WORKSPACE_PACKAGES.map((name) => [
  `@conductor/${name}`,
  `./packages/${name}/src/index.ts`,
]);

const resolverExtensions = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'];

const frameworkImports = [
  'node:*',
  '@cloudflare/*',
  'hono',
  'hono/*',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'drizzle-orm',
  'drizzle-orm/*',
  'zod',
  '@google/genai',
  'better-sqlite3',
  'node-pty',
  'vite',
  'vitest',
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/playwright-report/**',
      '**/test-results/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.strictTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.typecheck.json',
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.node },
    },
    plugins: { boundaries },
    settings: {
      'boundaries/elements': [
        { type: 'domain', pattern: 'packages/domain/**' },
        { type: 'application', pattern: 'packages/application/**' },
        { type: 'contracts', pattern: 'packages/contracts/**' },
        { type: 'engine', pattern: 'packages/{ai-engine,gamification}/**' },
        { type: 'ui-kit', pattern: 'packages/ui-kit/**' },
        { type: 'testing', pattern: 'packages/testing/**' },
        { type: 'ui', pattern: 'apps/{cloud-web,local-web}/**' },
        { type: 'app', pattern: 'apps/{cloud-api,local-agent}/**' },
      ],
      'boundaries/files': [
        { pattern: '**/test/**', category: 'test' },
        { pattern: '**/*.test.{ts,tsx}', category: 'test' },
      ],
      'import/resolver': {
        alias: { map: aliasEntries, extensions: resolverExtensions },
        node: { extensions: resolverExtensions },
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      eqeqeq: ['error', 'always'],
      'max-lines': ['error', { max: 250, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 25, skipBlankLines: true, skipComments: true, IIFEs: true }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-var': 'error',
      'prefer-const': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            { from: { element: { type: 'domain' } }, allow: { to: { element: { type: 'domain' } } } },
            {
              from: { element: { type: 'application' } },
              allow: { to: { element: { types: ['domain', 'application'] } } },
            },
            {
              from: { element: { type: 'contracts' } },
              allow: { to: { element: { types: ['domain', 'application', 'contracts'] } } },
            },
            {
              from: { element: { type: 'engine' } },
              allow: { to: { element: { types: ['domain', 'application', 'contracts', 'engine'] } } },
            },
            {
              from: { element: { type: 'ui-kit' } },
              allow: { to: { element: { types: ['contracts', 'ui-kit'] } } },
            },
            {
              from: { element: { type: 'testing' } },
              allow: {
                to: {
                  element: { types: ['domain', 'application', 'contracts', 'engine', 'ui-kit', 'testing'] },
                },
              },
            },
            {
              from: { element: { type: 'ui' } },
              allow: { to: { element: { types: ['contracts', 'ui-kit', 'testing', 'ui'] } } },
            },
            {
              from: { element: { type: 'app' } },
              allow: {
                to: {
                  element: {
                    types: ['domain', 'application', 'contracts', 'engine', 'ui-kit', 'testing', 'app'],
                  },
                },
              },
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/domain/src/**/*.ts', 'packages/application/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: frameworkImports,
              message:
                'Domain and application layers are framework-free. Depend on a port owned by application instead.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/test/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
    rules: {
      'max-lines': 'off',
      'max-lines-per-function': 'off',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: {
      'no-console': 'off',
    },
  },
  prettier,
);
