import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// DATABASE_URL comes from .env: a local PostgreSQL database by default, or a Supabase connection string.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/parseflow_dev',
  },
});
