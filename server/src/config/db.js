import mongoose from 'mongoose';
import logger from '../utils/logger.js';

export async function connectDB({ uri = process.env.MONGO_URI, dbName = process.env.DB_NAME || 'escrowx' } = {}) {
  const conn = await mongoose.connect(uri, {
    dbName,
    appName: 'escrowx-v2',
  });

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
