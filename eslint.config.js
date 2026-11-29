import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const apiSrc = 'apps/api/src';

/** Forbid imports matching these patterns from files in a layer (the clean-architecture rule). */
const layerRule = (message, patterns) => ({
  'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }],
});

const frameworkPackages = [
  'fastify',
  'fastify-*',
  '@fastify/*',
  'drizzle-orm',
  'drizzle-orm/*',
  'pg',
  'pg-boss',
  'jose',
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      'packages/api-spec/src/schema.d.ts',
      'docs/mockups/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['**/test/**', '**/*.test.ts', '**/*.test.tsx'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },

  // ---- Dependency rule (docs/architecture.md §5.1): arrows point inward only. ----
  {
    files: [`${apiSrc}/domain/**/*.ts`],
    rules: layerRule(
      'The domain layer must not depend on application, infrastructure, HTTP or frameworks.',
      [
        '**/application/**',
        '**/infrastructure/**',
        '**/http/**',
        '**/worker/**',
        ...frameworkPackages,
        'zod',
      ],
    ),
  },
  {
    files: [`${apiSrc}/application/**/*.ts`],
    ignores: [`${apiSrc}/application/**/*.test.ts`],
    rules: layerRule(
      'The application layer depends on ports, not on infrastructure, HTTP or frameworks.',
      ['**/infrastructure/**', '**/http/**', '**/worker/**', ...frameworkPackages],
    ),
  },
  {
    files: [`${apiSrc}/http/**/*.ts`],
    rules: layerRule('HTTP handlers call use cases; they must not reach into infrastructure.', [
      '**/infrastructure/**',
      'drizzle-orm',
      'drizzle-orm/*',
      'pg',
      'pg-boss',
    ]),
  },
);
