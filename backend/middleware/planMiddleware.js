const { FEATURE_REQUIRED_PLAN } = require('../config/plansCatalog');

/**
 * Enforce 15-Day Trial Expiry Soft-Lock on mutating requests.
 * Read-only GET requests remain accessible so expired trial users can view old data.
 */
const checkPlanExpiry = (req, res, next) => {
  if (req.user?.role === 'super_admin') return next();
  const plan = req.tenantPlan;
  if (!plan) return next();

  if (plan.subscription_status === 'TRIAL_EXPIRED' && req.method !== 'GET') {
    const url = req.originalUrl || '';
    if (url.startsWith('/api/org/billing') || url.startsWith('/api/auth')) {
      return next();
    }
    return res.status(403).json({
      success: false,
      code: 'TRIAL_EXPIRED',
      subscription_status: 'TRIAL_EXPIRED',
      message: 'Your 15-day trial has ended. Please upgrade your plan or contact the Aevyom team.',
    });
  }
  return next();
};

/**
 * Strict Plan-Based Feature Gating Middleware.
 * Checks if the tenant's active plan includes `featureKey`.
 */
const requirePlanFeature = (featureKey) => (req, res, next) => {
  if (req.user?.role === 'super_admin') return next();
  const plan = req.tenantPlan;
  if (!plan) return next();

  // First check if trial expired on mutating requests
  if (plan.subscription_status === 'TRIAL_EXPIRED' && req.method !== 'GET') {
    return res.status(403).json({
      success: false,
      code: 'TRIAL_EXPIRED',
      subscription_status: 'TRIAL_EXPIRED',
      message: 'Your 15-day trial has ended. Please upgrade your plan or contact the Aevyom team.',
    });
  }

  if (plan.plan_code === 'CUSTOM') return next();

  const enabled = Array.isArray(plan.enabled_features) ? plan.enabled_features : [];
  if (!enabled.includes(featureKey)) {
    const requiredPlan = FEATURE_REQUIRED_PLAN[featureKey] || 'STANDARD';
    return res.status(403).json({
      success: false,
      code: 'PLAN_UPGRADE_REQUIRED',
      required_plan: requiredPlan,
      feature: featureKey,
      plan_code: plan.plan_code,
      message: `This feature (${featureKey}) requires the ${requiredPlan} plan. Please upgrade to unlock it.`,
    });
  }

  return next();
};

module.exports = {
  checkPlanExpiry,
  requirePlanFeature,
};
