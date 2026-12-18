require('dotenv').config();
const { connectPostgres, disconnectPostgres } = require('./config/db');
const { ensureDefaultAdmin } = require('./controllers/authController');

const runSeed = async () => {
  try {
    await connectPostgres();
    const admin = await ensureDefaultAdmin();
    console.log('[Prisma Seed]: Database seed completed.', admin ? `Admin ready: ${admin.email}` : '');
    await disconnectPostgres();
    process.exit(0);
  } catch (error) {
    console.error('[Prisma Seed Error]:', error);
    await disconnectPostgres().catch(() => {});
    process.exit(1);
  }
};

runSeed();
