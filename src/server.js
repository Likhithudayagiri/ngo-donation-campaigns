const env = require('./config/env');
const { initDatabase } = require('./config/db');
const app = require('./app');

async function startServer() {
  try {
    await initDatabase(env.sqliteDbPath);
    app.listen(env.port, () => {
      console.log(`Server listening on port ${env.port} (${env.nodeEnv})`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

startServer();
