import { defineConfig } from "drizzle-kit";

// Only used to GENERATE SQL migrations from src/db/schema.ts (stage 2).
// Migrations are APPLIED with `wrangler d1 migrations apply`.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./migrations",
});
