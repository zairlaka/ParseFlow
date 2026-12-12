import './load-env.js';
import { loadConfig, ConfigError } from './config/env.js';
import { createLogger } from './common/logger.js';
import { createApp } from './app.js';
import { buildServices } from './container.js';

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }
  const logger = createLogger(config.logLevel);
  const services = buildServices(config);
  const app = createApp({ config, logger, services });
  void services.pipeline.recoverPending().then((n) => {
    if (n > 0) logger.info('jobs_recovered', { count: n });
  });
  app.listen(config.port, () => {
    logger.info('api_listening', { port: config.port, storage: config.storage.provider, env: config.nodeEnv });
  });
}

main();
