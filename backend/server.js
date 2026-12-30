const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { tenantAutoStampPlugin } = require('./utils/tenantContext');

// Register global multi-tenant auto-stamp plugin before models are loaded
mongoose.plugin(tenantAutoStampPlugin);

dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Root test route
app.get('/', (req, res) => {
  res.json({ message: "Backend is running successfully!" });
});

// Connect Database & Ensure Initial Data
const seedData = require('./seed.js');
const { ensureDefaultAdmin } = require('./controllers/authController');
const migrateToMultiTenant = require('./migrateToMultiTenant');
const { startRenewalCron } = require('./services/renewalEngine');

connectDB().then(async () => {
  try {
    const Party = require('./models/Party');
    const partyCount = await Party.countDocuments();
    if (partyCount === 0) {
      console.log('[Database Seed]: Seeding initial manufacturing ERP data...');
      await seedData();
    }
    // Ensure default admin user is seeded once DB is ready
    await ensureDefaultAdmin();
    // Run safe multi-tenant SaaS migration & seed plans + super_admin
    await migrateToMultiTenant();
    // Start daily automated renewal status engine
    startRenewalCron();
  } catch (err) {
    console.warn('[Database Seed Warning]:', err.message);
  }
});


// Middleware to enforce user authentication & multi-tenant data isolation
const { protect, verifySuperAdmin } = require('./middleware/authMiddleware');
const { getSignedPaymentProof } = require('./controllers/approvalController');

// Signed private payment proof viewer (HMAC-verified, short-lived)
app.get('/api/approvals/proof/:id', getSignedPaymentProof);

// API Routes
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/super-admin', protect, verifySuperAdmin, require('./routes/superAdminRoutes'));
app.use('/api/org', protect, require('./routes/orgModulesRoutes'));
app.use('/api/operations', protect, require('./routes/operationsRoutes'));
app.use('/api/approvals', protect, require('./routes/approvalRoutes'));
app.use('/api/qc', protect, require('./routes/qcRoutes'));
app.use('/api/ai', protect, require('./routes/aiRoutes'));
app.use('/api/parties', protect, require('./routes/partyRoutes'));
app.use('/api/payments', protect, require('./routes/paymentRoutes'));
app.use('/api/orders', protect, require('./routes/orderRoutes'));
app.use('/api/dispatch-orders', protect, require('./routes/orderRoutes'));
app.use('/api/inventory', protect, require('./routes/inventoryRoutes'));
app.use('/api/migration', protect, require('./routes/migrationRoutes'));
app.use('/api/transactions', protect, require('./routes/transactionRoutes'));
app.use('/api/historical-bills', protect, require('./routes/historicalBillRoutes'));

// Health check
app.get('/api/health', async (req, res) => {
  const { checkPostgresHealth } = connectDB;
  const pgHealth = await checkPostgresHealth();
  const mongoConnected = mongoose.connection && mongoose.connection.readyState === 1;
  const healthy = mongoConnected || pgHealth.connected;
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'OK' : 'DEGRADED',
    service: 'Manufacturing ERP API',
    database: mongoConnected
      ? {
          connected: true,
          engine: 'MongoDB',
          orm: 'Mongoose',
          host: mongoose.connection.host,
        }
      : {
          connected: pgHealth.connected,
          engine: pgHealth.engine,
          orm: pgHealth.orm,
          type: 'PostgreSQL (Prisma)',
          ...(pgHealth.error ? { error: pgHealth.error } : {}),
        },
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

const startServer = (port) => {
  const server = app.listen(port, () => {
    console.log(`==================================================`);
    console.log(`🚀 Manufacturing ERP Backend API Server Running`);
    console.log(`📍 Endpoint: http://localhost:${port}`);
    console.log(`==================================================`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      const nextPort = Number(port) + 1;
      console.warn(`[Port Conflict]: Port ${port} is in use, retrying on port ${nextPort}...`);
      startServer(nextPort);
    } else {
      console.error('[Server Error]:', err);
    }
  });
};

const PORT = process.env.PORT || 5000;
startServer(PORT);

