import { loadConfig } from './config';
import { createServer } from './app';

async function main() {
  const config = loadConfig();
  const server = await createServer(config);
  await server.listen();

  // Graceful shutdown (Render/Docker send SIGTERM before stopping the container).
  const shutdown = (signal: string) => {
    server.app.log.info({ signal }, 'Received shutdown signal');
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    server
      .stop()
      .then(() => process.exit(0))
      .catch((err) => {
        server.app.log.error({ err }, 'Error during shutdown');
        process.exit(1);
      });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
