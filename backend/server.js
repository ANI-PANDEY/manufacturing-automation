const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { checkPostgresHealth, disconnectPostgres } = require('./config/db');
const { getClusterStats } = require('./config/clusterManager');
const { ensureDefaultAdmin } = require('./controllers/authController');
const { startRenewalCron } = require('./services/renewalEngine');

dotenv.config();

if (
  process.env.NODE_ENV === 'production' &&
  !(process.env.JWT_SECRET && String(process.env.JWT_SECRET).trim())
) {
  console.error('[Startup Fatal]: JWT_SECRET environment variable must be configured in production.');
  process.exit(1);
}

const app = express();

const parseAllowedOrigins = () => {
  const envOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const devOrigins =
    process.env.NODE_ENV !== 'production'
      ? ['http://localhost:3030', 'http://127.0.0.1:3030', 'http://localhost:5173', 'http://127.0.0.1:5173']
      : [];
  return new Set([...envOrigins, ...devOrigins]);
};

const allowedOrigins = parseAllowedOrigins();

// Middleware
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.trim().replace(/\/+$/, '');
      if (allowedOrigins.has(cleanOrigin)) {
        return callback(null, true);
      }
      if (process.env.NODE_ENV !== 'production' && !process.env.CORS_ORIGIN) {
        return callback(null, true);
      }
      return callback(new Error(`CORS origin blocked: ${cleanOrigin}`));
    },
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-impersonate-tenant',
      'x-staff-id',
      'x-staff-name',
      'x-staff-role',
    ],
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Root test route
app.get('/', (req, res) => {
  res.json({ message: 'Backend is running successfully!' });
});

const initializePostgres = async () => {
  try {
    const health = await checkPostgresHealth();
    if (!health.connected) {
      console.error('[PostgreSQL Error]: Could not connect to PostgreSQL:', health.error);
      return;
    }
    console.log('[PostgreSQL]: Control-Plane & Tenant Cluster Engine Ready via Prisma');

    await ensureDefaultAdmin();
    startRenewalCron();
  } catch (err) {
    console.warn('[PostgreSQL Bootstrap Warning]:', err.message);
  }
};

initializePostgres();

// Middleware to enforce user authentication & multi-tenant data isolation
const { protect, verifySuperAdmin } = require('./middleware/authMiddleware');

// API Routes
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/super-admin', protect, verifySuperAdmin, require('./routes/superAdminRoutes'));
app.use('/api/org', protect, require('./routes/orgModulesRoutes'));
app.use('/api/parties', protect, require('./routes/partyRoutes'));
app.use('/api/payments', protect, require('./routes/paymentRoutes'));
app.use('/api/orders', protect, require('./routes/orderRoutes'));
app.use('/api/inventory', protect, require('./routes/inventoryRoutes'));
app.use('/api/migration', protect, require('./routes/migrationRoutes'));
app.use('/api/transactions', protect, require('./routes/transactionRoutes'));
app.use('/api/historical-bills', protect, require('./routes/historicalBillRoutes'));

// Health check
app.get('/api/health', async (req, res) => {
  const pgHealth = await checkPostgresHealth();
  res.status(pgHealth.connected ? 200 : 503).json({
    status: pgHealth.connected ? 'OK' : 'DEGRADED',
    service: 'Manufacturing ERP API',
    database: pgHealth,
    clusters: getClusterStats(),
    timestamp: new Date().toISOString(),
  });
});

// Central Error Handler
app.use((err, req, res, next) => {
  console.error('[API Error]:', err.stack);
  res.status(500).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

let activeServer = null;

const startServer = (port) => {
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`==================================================`);
    console.log(`🚀 Manufacturing ERP Backend API Server Running`);
    console.log(`📍 Endpoint: http://localhost:${port}`);
    console.log(`==================================================`);
  });
  activeServer = server;

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && process.env.NODE_ENV !== 'production') {
      const nextPort = Number(port) + 1;
      console.warn(`[Port Conflict]: Port ${port} is in use, retrying on port ${nextPort}...`);
      startServer(nextPort);
    } else {
      console.error('[Server Error]:', err);
      if (process.env.NODE_ENV === 'production') process.exit(1);
    }
  });
};

const shutdownGracefully = async () => {
  if (activeServer) {
    await new Promise((resolve) => activeServer.close(() => resolve()));
  }
  await disconnectPostgres();
  process.exit(0);
};

process.on('SIGINT', shutdownGracefully);
process.on('SIGTERM', shutdownGracefully);

const PORT = process.env.PORT || 5000;
startServer(PORT);
