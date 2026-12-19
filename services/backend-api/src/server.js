import { createApiServer } from './app.js';

const { server, config, close } = createApiServer();

server.listen(config.port, config.host, () => {
  console.log(
    `[ScreenGuardian API v2.0] Listening on http://${config.host}:${config.port} (DB: ${config.dbPath})`
  );
  if (config.seedDemoData) {
    console.log('  Demo Login -> demo@screenguardian.app / Guardian#2026');
  }
});

const shutdown = () => {
  console.log('\n[ScreenGuardian API] Shutting down gracefully...');
  close().then(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
