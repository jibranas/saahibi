import { attachDatabasePool } from '@vercel/functions';
import mongoose from 'mongoose';

/**
 * Serverless invocations reuse a warm process, so the connection is cached on
 * `globalThis` rather than a module local — module state can be discarded
 * independently of the process, and reconnecting per request would exhaust
 * the Atlas connection pool.
 */
const cache = (globalThis.__saahibiMongo ??= {
  promise: null,
  ping: null,
  lastActiveAt: 0,
});

/**
 * Vercel suspends an instance between requests and its sockets don't survive
 * the pause. Closing idle connections quickly (and having `attachDatabasePool`
 * hold the function open until they close) means a resumed instance opens
 * fresh sockets instead of writing to dead ones.
 */
const MAX_IDLE_MS = 5_000;

const TRANSIENT_ERRORS = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoPoolClearedError',
  'MongoServerSelectionError',
]);

/**
 * Connects to MongoDB Atlas when MONGODB_URI is set.
 * If unset, the API still starts (add your URI in .env when ready).
 */
export async function connectDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri?.trim()) {
    console.warn(
      '[db] MONGODB_URI is not set — skipping MongoDB. Add it to .env when ready.'
    );
    return;
  }

  if (isDbConnected()) return;

  if (!cache.promise) {
    mongoose.set('strictQuery', true);

    cache.promise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10_000,
        maxIdleTimeMS: MAX_IDLE_MS,
      })
      .then((conn) => {
        const client = mongoose.connection.getClient();
        client.on('connectionCheckedIn', () => {
          cache.lastActiveAt = Date.now();
        });
        if (process.env.VERCEL) attachDatabasePool(client);
        cache.lastActiveAt = Date.now();
        console.log('[db] MongoDB connected');
        return conn;
      })
      .catch((err) => {
        // Clear the cache so the next request retries instead of resolving
        // against a permanently rejected promise.
        cache.promise = null;
        throw err;
      });
  }

  await cache.promise;
}

/**
 * After an idle gap, round-trips a ping before any route queries run, so a
 * dead socket fails here — once, shared by every concurrent request — rather
 * than clearing the pool under a burst of real queries.
 */
export async function ensureDbLive() {
  if (!isDbConnected()) return;
  if (Date.now() - cache.lastActiveAt < MAX_IDLE_MS) return;

  cache.ping ??= pingWithRetry().finally(() => {
    cache.ping = null;
  });
  await cache.ping;
}

async function pingWithRetry() {
  const admin = mongoose.connection.db.admin();
  try {
    await admin.ping();
  } catch (err) {
    if (!TRANSIENT_ERRORS.has(err?.name)) throw err;
    await admin.ping();
  }
  cache.lastActiveAt = Date.now();
}

export function isDbConnected() {
  return mongoose.connection.readyState === 1;
}
