require('dotenv').config();
const mongoose = require('mongoose');
const { createTenantPrismaExtension } = require('../utils/tenantContext');

let basePrismaInstance = null;
let prismaInstance = null;

/**
 * Lazily initializes and returns the Prisma client singleton extended with
 * AsyncLocalStorage tenant isolation.
 */
const getPrismaClient = () => {
  if (prismaInstance) {
    return prismaInstance;
  }

  const { PrismaClient } = require('@prisma/client');

  if (!globalThis.__basePrisma) {
    globalThis.__basePrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  basePrismaInstance = globalThis.__basePrisma;

  if (!globalThis.__tenantPrisma) {
    globalThis.__tenantPrisma = basePrismaInstance.$extends(createTenantPrismaExtension());
  }

  prismaInstance = globalThis.__tenantPrisma;
  return prismaInstance;
};

const connectPostgres = async () => {
  const client = getPrismaClient();
  await client.$connect();
  await client.$queryRaw`SELECT 1`;
  console.log('[PostgreSQL Connected]: Prisma Client verified via SELECT 1');
  return client;
};

const checkPostgresHealth = async () => {
  try {
    const client = getPrismaClient();
    await client.$queryRaw`SELECT 1`;
    return {
      connected: true,
      engine: 'PostgreSQL',
      orm: 'Prisma',
    };
  } catch (error) {
    return {
      connected: false,
      engine: 'PostgreSQL',
      orm: 'Prisma',
      error: error.message,
    };
  }
};

const disconnectPostgres = async () => {
  if (basePrismaInstance) {
    await basePrismaInstance.$disconnect();
  }
};

// Legacy MongoDB connection retained during Day 1-5 controller migration
const connectDB = async () => {
  try {
    const connStr = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/manufacturing_erp';
    const isAtlas = connStr.includes('mongodb+srv://') || connStr.includes('mongodb.net');
    
    console.log(`[MongoDB]: Connecting to ${isAtlas ? 'MongoDB Atlas Cluster' : 'Local MongoDB'}...`);

    const conn = await mongoose.connect(connStr, {
      serverSelectionTimeoutMS: 10000,
    });
    console.log(`[MongoDB Connected]: ${conn.connection.host} (Database: ${conn.connection.name})`);
    return conn;
  } catch (error) {
    console.warn(`[MongoDB Warning]: Could not connect to configured MongoDB (${error.message}).`);
    
    // On hosted cloud production (like Render), fail explicitly if DB unreachable
    if (process.env.NODE_ENV === 'production' && (process.env.RENDER || process.env.VERCEL) && process.env.MONGO_URI) {
      console.error('[MongoDB Error]: Production database connection failed. Please verify Atlas network access / IP whitelist and credentials.');
      throw error;
    }

    console.warn('[MongoDB Fallback]: Starting In-Memory MongoDB Replica Set for seamless local execution...');
    try {
      const { MongoMemoryReplSet } = require('mongodb-memory-server');
      const mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
      const mongoUri = mongoServer.getUri();
      const conn = await mongoose.connect(mongoUri);
      console.log(`[In-Memory MongoDB Connected]: ${conn.connection.host}`);
      return conn;
    } catch (memError) {
      console.error(`[In-Memory MongoDB Error]: ${memError.message}`);
      return null;
    }
  }
};

module.exports = connectDB;
module.exports.connectDB = connectDB;
module.exports.getPrismaClient = getPrismaClient;
module.exports.connectPostgres = connectPostgres;
module.exports.checkPostgresHealth = checkPostgresHealth;
module.exports.disconnectPostgres = disconnectPostgres;
Object.defineProperty(module.exports, 'prisma', {
  enumerable: true,
  get: () => getPrismaClient(),
});
Object.defineProperty(module.exports, 'basePrisma', {
  enumerable: true,
  get: () => {
    getPrismaClient();
    return basePrismaInstance;
  },
});

