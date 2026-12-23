import tseslint from 'typescript-eslint';

const clock = 'Clock access is only allowed in src/core/time.';
const restrict = (patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

const network = [
  { selector: "CallExpression[callee.name='fetch']", message: 'No network access at runtime.' },
  {
    selector: 'NewExpression[callee.name=/^(WebSocket|XMLHttpRequest|EventSource)$/]',
    message: 'No network access at runtime.',
  },
];
const dates = [
  { selector: "NewExpression[callee.name='Date']", message: clock },
  { selector: "MemberExpression[object.name='Date'][property.name='now']", message: clock },
];

export default tseslint.config(
  { ignores: ['node_modules', 'android', 'dist', 'coverage', '.expo', 'src/core/db/migrations'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'error',
      'no-restricted-syntax': ['error', ...network, ...dates],
    },
  },
  { files: ['src/core/logger/**'], rules: { 'no-console': 'off' } },
  { files: ['src/core/time/**'], rules: { 'no-restricted-syntax': ['error', ...network] } },
  // ARCHITECTURE.md section 2: layers only point downwards.
  {
    files: ['src/app/**', 'src/design-system/**', 'src/features/*/ui/**'],
    rules: restrict([
      { group: ['@/features/*/data/*', '@/features/backup/engine/*'], message: 'UI uses contracts only.' },
      {
        group: ['@/core/db', '@/core/db/*', '!@/core/db/compose'],
        message: 'UI never touches the database.',
      },
      { group: ['expo-sqlite', 'drizzle-orm', 'drizzle-orm/*'], message: 'UI never touches the database.' },
    ]),
  },
  {
    files: ['src/features/*/data/**', 'src/features/backup/engine/**'],
    ignores: ['**/__tests__/**'],
    rules: restrict([
      {
        group: [
          'react',
          'react-native',
          'expo-router',
          '@/design-system',
          '@/design-system/*',
          '@/features/*/ui/*',
        ],
        message: 'Services never import UI.',
      },
    ]),
  },
  {
    files: ['src/core/**'],
    ignores: ['src/core/db/compose.ts', 'src/core/db/testing/**', '**/__tests__/**'],
    rules: restrict([{ group: ['@/features/*'], message: 'core never imports features.' }]),
  },
  { files: ['**/__tests__/**', 'src/core/db/testing/**'], rules: { 'no-restricted-syntax': 'off' } },
);
