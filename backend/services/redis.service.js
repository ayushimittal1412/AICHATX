import '../env.js';
import Redis from 'ioredis';

const host = process.env.REDIS_HOST?.trim() || '127.0.0.1';
const configuredPort = process.env.REDIS_PORT?.trim();
const port = configuredPort ? Number(configuredPort) : 6379;
const validPort = Number.isInteger(port) && port > 0 && port <= 65535;
const configError = validPort ? null : new Error('REDIS_PORT must be an integer between 1 and 65535.');
const redisClient = new Redis({
    host,
    port: validPort ? port : 6379,
    password: process.env.REDIS_PASSWORD?.trim() || undefined,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: attempt => Math.min(attempt * 500, 30000)
});

const REDIS_RECONNECT_LOG_INTERVAL_MS = 60000;
const REDIS_CONNECTION_TIMEOUT_MS = 5000;
let lastRedisLogAt = 0;
let suppressedRedisLogs = 0;
let connectionPromise;

export const REDIS_UNAVAILABLE_MESSAGE =
    'Authentication and project collaboration require Redis for token revocation checks. Redis is temporarily unavailable.';

export class RedisUnavailableError extends Error {
    constructor() {
        super(REDIS_UNAVAILABLE_MESSAGE);
        this.name = 'RedisUnavailableError';
        this.status = 503;
        this.code = 'REDIS_UNAVAILABLE';
    }
}

const reportRedisIssue = reason => {
    const now = Date.now();
    if (now - lastRedisLogAt < REDIS_RECONNECT_LOG_INTERVAL_MS) {
        suppressedRedisLogs += 1;
        return;
    }

    const suppressed = suppressedRedisLogs ? ` (${suppressedRedisLogs} similar events suppressed)` : '';
    console.warn(`Redis unavailable (${reason}); reconnecting with backoff.${suppressed}`);
    lastRedisLogAt = now;
    suppressedRedisLogs = 0;
};

const waitForRedisReady = () => new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
        clearTimeout(timer);
        redisClient.removeListener('ready', onReady);
        redisClient.removeListener('end', onEnd);
        redisClient.removeListener('error', onError);
    };
    const finish = error => {
        cleanup();
        if (error) reject(error);
        else resolve();
    };
    const onReady = () => finish();
    const onEnd = () => finish(new Error('Redis connection ended before becoming ready.'));
    const onError = error => finish(error);

    if (redisClient.status === 'ready') {
        resolve();
        return;
    }

    redisClient.once('ready', onReady);
    redisClient.once('end', onEnd);
    redisClient.once('error', onError);
    timer = setTimeout(() => finish(new Error('Timed out waiting for Redis to reconnect.')), REDIS_CONNECTION_TIMEOUT_MS);
});

redisClient.on('connect', () => {
    console.info('Redis connection established.');
});

redisClient.on('error', (error) => {
    reportRedisIssue(error.code || 'connection error');
});

redisClient.on('reconnecting', delay => {
    reportRedisIssue(`retry scheduled in ${delay}ms`);
});

redisClient.on('ready', () => {
    console.info('Redis connected and ready.');
    lastRedisLogAt = 0;
    suppressedRedisLogs = 0;
});

export const ensureRedisConnected = async () => {
    if (configError) throw new RedisUnavailableError();
    if (redisClient.status === 'ready') return;

    if (!connectionPromise) {
        connectionPromise = (async () => {
            try {
                if (redisClient.status === 'wait') {
                    await redisClient.connect();
                } else if (['connecting', 'connect', 'reconnecting'].includes(redisClient.status)) {
                    await waitForRedisReady();
                } else {
                    throw new Error(`Redis client is ${redisClient.status}.`);
                }
            } catch {
                throw new RedisUnavailableError();
            }
        })().finally(() => {
            connectionPromise = undefined;
        });
    }

    await connectionPromise;
};

export const isTokenBlacklisted = async token => {
    try {
        await ensureRedisConnected();
        return Boolean(await redisClient.get(token));
    } catch {
        throw new RedisUnavailableError();
    }
};

export const blacklistToken = async (token, ttlSeconds) => {
    try {
        await ensureRedisConnected();
        const result = await redisClient.set(token, 'logout', 'EX', ttlSeconds);
        if (result !== 'OK') throw new Error('Redis did not confirm the token blacklist operation.');
    } catch {
        throw new RedisUnavailableError();
    }
};

export default redisClient;