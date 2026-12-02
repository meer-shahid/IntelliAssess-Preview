const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);
const app = require('./app');
const connectDB = require('./config/db');
const env = require('./config/env');

const startServer = async () => {
  // Connect to database first
  await connectDB();

  const server = app.listen(env.PORT, () => {
    console.log('\n================================================');
    console.log(`🚀 IntelliAssess API Server`);
    console.log(`   Port     : ${env.PORT}`);
    console.log(`   Env      : ${env.NODE_ENV}`);
    console.log(`   URL      : http://localhost:${env.PORT}`);
    console.log('================================================\n');
  });

  // Graceful shutdown
  const shutdown = (signal) => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    server.close(async () => {
      const mongoose = require('mongoose');
      await mongoose.connection.close();
      console.log('✅ Server and database connections closed.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  });
};

startServer();
