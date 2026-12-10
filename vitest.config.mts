import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  // Vite's built-in oxc transform handles TSX with the automatic JSX runtime.
  resolve: {
    alias: { '@': root },
  },
  test: {
    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    // Route handlers and lib code run in node; components and pages run in
    // jsdom. The file extension decides which.
    projects: [
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['**/*.test.ts'],
          exclude: ['node_modules/**', '.next/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          environment: 'jsdom',
          include: ['**/*.test.tsx'],
          exclude: ['node_modules/**', '.next/**'],
          setupFiles: ['./test/setup-ui.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: [
        'app/**/*.{ts,tsx}',
        'components/**/*.tsx',
        'hooks/**/*.ts',
        'lib/**/*.ts',
        'proxy.ts',
      ],
      exclude: [
        '**/*.test.{ts,tsx}',
        // Generated: shadcn/ui primitives and Supabase-generated DB types.
        'components/ui/**',
        'lib/types/database.types.ts',
        // Framework shell: loads next/font, which only runs under Next's compiler.
        'app/layout.tsx',
      ],
      reporter: ['text-summary', 'text', 'html', 'json-summary'],
      thresholds: {
        lines: 80,
        statements: 80,
        functions: 80,
        branches: 80,
      },
    },
  },
});
