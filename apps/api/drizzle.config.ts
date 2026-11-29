import { defineConfig } from 'drizzle-kit';

// `pnpm db:generate` diffs the schema against existing migrations and writes new SQL.
// It does not need a database connection.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/infrastructure/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
});
