import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

/**
 * Loads the repository-root .env file for the server and the worker. The path is resolved from this file, so it
 * works whether the process is started from the repo root or from apps/api. Variables already set in the
 * environment take precedence over the file.
 */
config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });
