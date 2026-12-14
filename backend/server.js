const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { basePrisma, checkPostgresHealth, disconnectPostgres } = require('./config/db');
const { ensureDefaultAdmin } = require('./controllers/authController');
const { startRenewalCron } = require('./services/renewalEngine');

dotenv.config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Root test route
app.get('/', (req, res) => {
  res.json({ message: 'Backend is running successfully!' });
});

const ensureDefaultPlansAndSuperAdmin = async () => {
  const defaultPlans = [
    {
      name: 'Starter',
      price: 1999,
      billing_cycle: 'monthly',
      max_users: 5,
      features: [
        'Inventory & Raw Materials',
        'Dispatch Invoices',
        'Party Ledger (Bahi-Khata)',
        'Up to 5 Staff Users',
      ],
      is_active: true,
    },
    {
      name: 'Growth',
      price: 4999,
      billing_cycle: 'monthly',
      max_users: 20,
      features: [
        'Everything in Starter',
        'Historical Bill Migration',
        'PDF & Excel Exports',
        'WhatsApp Billing Alerts',
        'Up to 20 Staff Users',
      ],
      is_active: true,
    },
    {
      name: 'Enterprise',
      price: 9999,
      billing_cycle: 'monthly',
      max_users: 100,
      features: [
        'Unlimited Parties & Invoices',
        'Multi-Branch Support',
        'Priority Dedicated Support',
        'Custom ERP Integrations',
      ],
      is_active: true,
    },
  ];

  for (const plan of defaultPlans) {
    const existing = await basePrisma.plan.findUnique({ where: { name: plan.name } });
    if (!existing) {
      await basePrisma.plan.create({ data: plan });
    }
  }

  const existingSuperAdmin = await basePrisma.user.findUnique({
    where: { email: 'superadmin@sahajo.com' },
  });
  if (!existingSuperAdmin) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = (val) => crypto.pbkdf2Sync(val, salt, 1000, 64, 'sha512').toString('hex');
    await basePrisma.user.create({
      data: {
        name: 'Founder & Super Admin',
        email: 'superadmin@sahajo.com',
        passwordHash: hash('superadmin123'),
        salt,
        securityCodeHash: hash('1234'),
        role: 'super_admin',
        tenant_id: null,
        companyName: 'Sahajo SaaS HQ',
      },
    });
    console.log('[Auth]: Default Super Admin created in PostgreSQL -> superadmin@sahajo.com');
  }
};

const initializePostgres = async () => {
  try {
    const health = await checkPostgresHealth();
    if (!health.connected) {
      console.error('[PostgreSQL Error]: Could not connect to PostgreSQL:', health.error);
      return;
    }
    console.log('[PostgreSQL Connected]: Prisma Client verified via SELECT 1');

    await ensureDefaultPlansAndSuperAdmin();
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

process.on('SIGINT', async () => {
  await disconnectPostgres();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await disconnectPostgres();
  process.exit(0);
});

const PORT = process.env.PORT || 5000;
startServer(PORT);
