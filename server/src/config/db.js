import mongoose from 'mongoose';
import logger from '../utils/logger.js';

function redactUri(uri = '') {
  return String(uri).replace(/\/\/([^@/]+)@/, '//***@');
}

export async function connectDB({ uri = process.env.MONGO_URI, dbName = process.env.DB_NAME || 'escrowx' } = {}) {
  if (!uri) {
    throw new Error('MONGO_URI is not set. Copy .env.example to .env and configure MongoDB.');
  }
  let conn;
  try {
    conn = await mongoose.connect(uri, {
      dbName,
      appName: 'escrowx-v2',
      serverSelectionTimeoutMS: Number(process.env.MONGO_SELECTION_TIMEOUT_MS || 10_000),
    });
  } catch (err) {
    throw new Error(
      `Could not connect to MongoDB at ${redactUri(uri)}: ${err.message}. ` +
        'Start a replica set (npm run dev:db or docker compose) or fix MONGO_URI.'
    );
  }

  if (process.env.NODE_ENV !== 'test') {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello?.setName) {
      throw new Error(
        'MongoDB must run as a replica set (transactions require hello.setName). Check docker-compose.dev.yml.'
      );
    }
  }

  logger.info(`MongoDB Connected: ${conn.connection.host}`);
  return conn;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
