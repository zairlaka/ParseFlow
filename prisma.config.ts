import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// DATABASE_URL is environment-driven: local PostgreSQL or Supabase's connection string.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://zairomer@localhost:5432/parseflow_dev',
  },
});
