import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import passport from './config/passport.js';
import { isRedisHealthy } from './config/redis.js';
import { requestIdMiddleware, getRequestContext } from './middlewares/requestId.js';
import { globalErrorHandler, notFound } from './middlewares/errorHandler.js';
import { globalRateLimiter } from './middlewares/rateLimiter.js';
import { sanitizeNoSQL } from './middlewares/validate.js';
import logger from './utils/logger.js';
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import productRoutes from './routes/product.routes.js';
import orderRoutes from './routes/order.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import { razorpayWebhook } from './controllers/payment.controller.js';
import chatRoutes from './routes/chat.routes.js';
import adminRoutes from './routes/admin.routes.js';
import disputeRoutes from './routes/dispute.routes.js';
import reviewRoutes from './routes/review.routes.js';

export function createApp({ mountTestRoutes, getShuttingDown } = {}) {
  // Rely on strict Zod schemas + sanitizeNoSQL at HTTP boundaries instead of global sanitizeFilter
  // (Mongoose 9 sanitizeFilter rewrites internal $ne/$lte/$gte/$in filters into $eq objects).
  mongoose.set('sanitizeFilter', false);
  mongoose.set('strictQuery', 'throw');

  const app = express();

  // Keep Express default 'simple' query parser; never enable 'extended' (EX-034).
  const trustProxyHops = Number(process.env.TRUST_PROXY || 0);
  if (trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CLIENT_URL || 'http://localhost:5173',
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-EscrowX-CSRF',
        'Idempotency-Key',
        'X-Request-Id',
      ],
    })
  );

  if (process.env.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => {
        const ctx = getRequestContext();
        logger.info('http_request', {
          requestId: ctx.requestId,
          method: req.method,
          path: req.originalUrl?.split('?')[0],
          status: res.statusCode,
          durationMs: Date.now() - start,
        });
      });
      next();
    });
  }

  // Webhook uses raw body for Razorpay HMAC verification before express.json parses it.
  app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), razorpayWebhook);

  // JSON bodies are small (images go through multipart uploads), so a 1 MB cap
  // limits memory abuse. 'simple' urlencoded parsing avoids nested-object input.
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(sanitizeNoSQL);
  app.use(cookieParser());
  app.use('/api', globalRateLimiter);
  app.use(passport.initialize());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });
  app.get('/health/ready', async (_req, res) => {
    if (typeof getShuttingDown === 'function' && getShuttingDown()) {
      return res.status(503).json({
        status: 'shutting_down',
        mongo: 'shutting_down',
        redis: 'shutting_down',
      });
    }

    const mongoOk = mongoose.connection.readyState === 1;
    let mongoStatus = 'down';
    if (mongoOk) {
      try {
        await mongoose.connection.db.admin().ping();
        mongoStatus = 'up';
      } catch {
        mongoStatus = 'down';
      }
    }

    const redisStatus = isRedisHealthy() ? 'up' : 'degraded';
    const statusCode = mongoStatus === 'up' ? 200 : 503;
    return res.status(statusCode).json({
      status: mongoStatus === 'up' ? 'ok' : 'unavailable',
      mongo: mongoStatus,
      redis: redisStatus,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/chats', chatRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/disputes', disputeRoutes);
  app.use('/api/reviews', reviewRoutes);

  if (typeof mountTestRoutes === 'function') {
    mountTestRoutes(app);
  }

  app.use(notFound);
  app.use(globalErrorHandler);

  return app;
}
