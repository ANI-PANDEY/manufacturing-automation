import axios from 'axios';

// Resolve base API URL dynamically from environment variables with localhost fallback
const getApiBaseUrl = () => {
  const envUrl =
    (typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL)) ||
    (typeof process !== 'undefined' && process.env && (process.env.REACT_APP_API_BASE_URL || process.env.REACT_APP_API_URL)) ||
    'http://localhost:5000';

  const trimmed = envUrl.trim().replace(/\/+$/, '');
  // Ensure the /api path suffix is present
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
};

const API_BASE_URL = getApiBaseUrl();
export const API_ORIGIN = API_BASE_URL.replace(/\/api$/, '');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor to attach Authorization & Super Admin Impersonation headers
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('erp_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const impersonateId = localStorage.getItem('erp_impersonate_tenant_id');
    if (impersonateId) {
      config.headers['X-Impersonate-Tenant'] = impersonateId;
    }
    const activeStaff = localStorage.getItem('erp_active_staff');
    if (activeStaff) {
      try {
        const staffObj = JSON.parse(activeStaff);
        if (staffObj?._id) config.headers['X-Staff-Id'] = staffObj._id;
        if (staffObj?.full_name) config.headers['X-Staff-Name'] = staffObj.full_name;
        if (staffObj?.role) config.headers['X-Staff-Role'] = staffObj.role;
      } catch (_) {}
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Interceptor to catch mid-session subscription lock & plan/trial gating
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const code = error.response?.data?.code;
    if (error.response?.status === 403 && code === 'SUBSCRIPTION_LOCKED') {
      window.dispatchEvent(
        new CustomEvent('erp:subscription-locked', { detail: error.response.data })
      );
    } else if (
      error.response?.status === 403 &&
      (code === 'TRIAL_EXPIRED' || code === 'PLAN_UPGRADE_REQUIRED')
    ) {
      window.dispatchEvent(
        new CustomEvent('erp:plan-gate', { detail: error.response.data })
      );
    }
    return Promise.reject(error);
  }
);

export const authService = {
  login: (credentials) => api.post('/auth/login', credentials),
  register: (userData) => api.post('/auth/register', userData),
  resetPassword: (data) => api.post('/auth/reset-password', data),
  getMe: () => api.get('/auth/me'),
  updateProfile: (data) => api.put('/auth/profile', data),
};

export const partyService = {
  getAll: (params) => api.get('/parties', { params }),
  getParties: (params) => api.get('/parties', { params }),
  getById: (id) => api.get(`/parties/${id}`),
  create: (data) => api.post('/parties', data),
  bulkImport: (data) => api.post('/parties/bulk-import', data),
  migrateBulk: (data) => api.post('/parties/migrate-bulk', data),
  getLedgerSummary: (partyId) => api.get(`/parties/${partyId}/ledger-summary`),
  delete: (id) => api.delete(`/parties/${id}`),
  update: (id, data) => api.put(`/parties/${id}`, data),
  getLedger: (id, params) => api.get(`/parties/${id}/ledger`, { params }),
  getHistoricalBills: (partyId) => api.get(`/parties/${partyId}/historical-bills`),
};

export const transactionService = {
  receivePayment: (data) => api.post('/transactions/receive-payment', data),
  getByParty: (partyId) => api.get(`/transactions/party/${partyId}`),
  getById: (id) => api.get(`/transactions/${id}`),
  update: (id, data) => api.put(`/transactions/${id}`, data),
  delete: (id) => api.delete(`/transactions/${id}`),
};

export const orderService = {
  getAll: (params) => api.get('/orders', { params }),
  getById: (id) => api.get(`/orders/${id}`),
  create: (data) => api.post('/orders', data),
  update: (id, data) => api.patch(`/orders/${id}`, data),
  dispatch: (id, data = {}) => api.post(`/orders/${id}/dispatch`, data),
  getLastPrices: (productId, customerId) =>
    api.get('/orders/last-prices', { params: { productId, customerId } }),
  bulkImport: (data) => api.post('/orders/bulk-import', data),
  delete: (id) => api.delete(`/orders/${id}`),
};

export const paymentService = {
  receive: (data) => api.post('/payments/receive', data),
  receiveTransaction: (data) => api.post('/transactions/receive-payment', data),
  getByParty: (partyId) => api.get(`/payments/party/${partyId}`),
  getById: (id) => api.get(`/payments/${id}`),
  update: (id, data) => api.put(`/payments/${id}`, data),
  delete: (id) => api.delete(`/payments/${id}`),
};

export const inventoryService = {
  getRawMaterials: () => api.get('/inventory/raw-materials'),
  inwardRawMaterial: (data) => api.post('/inventory/raw-materials/inward', data),
  bulkImportRawMaterials: (data) => api.post('/inventory/raw-materials/bulk-import', data),
  restockRawMaterial: (data) => api.post('/inventory/raw-materials/restock', data),
  deleteRawMaterial: (id) => api.delete(`/inventory/raw-materials/${id}`),
  getProducts: () => api.get('/inventory/products'),
  createProduct: (data) => api.post('/inventory/products', data),
  bulkUploadProducts: (data) => api.post('/inventory/products/bulk-upload', data),
  restockProduct: (data) => api.post('/inventory/products/restock', data),
  deleteProduct: (id) => api.delete(`/inventory/products/${id}`),
};

export const migrationService = {
  getStats: () => api.get('/migration/status'),
  importParties: (data) => api.post('/migration/parties', data),
  importProducts: (data) => api.post('/migration/products', data),
  importRawMaterials: (data) => api.post('/migration/raw-materials', data),
  importOrders: (data) => api.post('/migration/orders', data),
  importHistoricalBills: (data) => api.post('/migration/historical-bills', data),
};

export const historicalBillService = {
  create: (data) => api.post('/historical-bills', data),
  getByParty: (partyId) => api.get(`/parties/${partyId}/historical-bills`),
  getById: (billId) => api.get(`/historical-bills/${billId}`),
  update: (billId, data) => api.put(`/historical-bills/${billId}`, data),
  delete: (billId) => api.delete(`/historical-bills/${billId}`),
  getPrintData: (billId) => api.get(`/historical-bills/${billId}/print-data`),
};

export const superAdminService = {
  getOverview: () => api.get('/super-admin/overview'),
  getTenants: (params) => api.get('/super-admin/tenants', { params }),
  createTenant: (data) => api.post('/super-admin/tenants', data),
  updateTenant: (id, data) => api.put(`/super-admin/tenants/${id}`, data),
  updateTenantPlan: (id, data) => api.put(`/super-admin/tenants/${id}/plan`, data),
  updateTenantStatus: (id, status) => api.patch(`/super-admin/tenants/${id}/status`, { status }),
  deleteTenant: (id) => api.delete(`/super-admin/tenants/${id}`),
  impersonateTenant: (id) => api.post(`/super-admin/tenants/${id}/impersonate`),
  getTenantLogs: (id) => api.get(`/super-admin/tenants/${id}/logs`),
  getAllLogs: () => api.get('/super-admin/logs'),
  getPlans: () => api.get('/super-admin/plans'),
  createPlan: (data) => api.post('/super-admin/plans', data),
  updatePlan: (id, data) => api.put(`/super-admin/plans/${id}`, data),
  runRenewalCheck: () => api.post('/super-admin/run-renewal-check'),
};

export const operationsService = {
  getWarehouses: () => api.get('/operations/warehouses'),
  createWarehouse: (data) => api.post('/operations/warehouses', data),
  deleteWarehouse: (id) => api.delete(`/operations/warehouses/${id}`),
  getInventoryMatrix: () => api.get('/operations/inventory-matrix'),
  saveInventoryMatrix: (updates) => api.put('/operations/inventory-matrix', { updates }),
  getTransfers: () => api.get('/operations/transfers'),
  createTransfer: (data) => api.post('/operations/transfers', data),
  getShipments: () => api.get('/operations/shipments'),
  createShipment: (data) => api.post('/operations/shipments', data),
  updateShipmentStatus: (id, data) => api.patch(`/operations/shipments/${id}`, data),
  deleteShipment: (id) => api.delete(`/operations/shipments/${id}`),
  getDamagedRecords: () => api.get('/operations/damaged'),
  createDamagedRecord: (data) => api.post('/operations/damaged', data),
  deleteDamagedRecord: (id) => api.delete(`/operations/damaged/${id}`),
  getCartonPresets: () => api.get('/operations/cartons'),
  createCartonPreset: (data) => api.post('/operations/cartons', data),
  deleteCartonPreset: (id) => api.delete(`/operations/cartons/${id}`),
};

export const approvalService = {
  getPending: (params) => api.get('/approvals/pending', { params }),
  getAll: (params) => api.get('/approvals', { params }),
  approve: (id, data = {}) => api.post(`/approvals/${id}/approve`, data),
  reject: (id, rejection_reason) => api.post(`/approvals/${id}/reject`, { rejection_reason }),
  uploadProof: (data) => api.post('/approvals/upload-proof', data),
  getSettings: () => api.get('/approvals/settings'),
  updateSettings: (data) => api.put('/approvals/settings', data),
};

export const qcService = {
  getPreDispatchPending: (params) => api.get('/qc/pre-dispatch/pending', { params }),
  submitPreDispatch: (orderId, data) => api.post(`/qc/pre-dispatch/${orderId}/submit`, data),
  togglePreDispatch: (orderId, requires_qc) => api.post(`/qc/pre-dispatch/${orderId}/toggle`, { requires_qc }),
  getReturns: (params) => api.get('/qc/returns', { params }),
  initiateReturn: (data) => api.post('/qc/returns/initiate', data),
  inspectReturn: (qcId, data) => api.post(`/qc/returns/${qcId}/inspect`, data),
  getReturnsSummary: (params) => api.get('/qc/reports/returns-summary', { params }),
  uploadProof: (data) => api.post('/qc/upload-proof', data),
};

export const aiService = {
  chat: (message, conversation_id = null) => api.post('/ai/chat', { message, conversation_id }),
  getInsights: () => api.get('/ai/insights'),
  scanBill: (data) => api.post('/ai/ocr/scan-bill', data),
};

export const orgService = {
  getMembers: () => api.get('/org/team/members'),
  addMember: (data) => api.post('/org/team/members', data),
  updateMember: (id, data) => api.put(`/org/team/members/${id}`, data),
  revokeMember: (id) => api.post(`/org/team/members/${id}/revoke`),
  switchPin: (pin) => api.post('/org/team/switch-pin', { pin }),

  getBilling: () => api.get('/org/billing'),
  activatePlan: (data) => api.post('/org/billing/activate', data),
  updateOrgProfile: (data) => api.put('/org/billing/org-profile', data),

  getAuditLogs: (params) => api.get('/org/audit-logs', { params }),

  getNotifications: () => api.get('/org/notifications'),
  markNotificationRead: (id) => api.patch(`/org/notifications/${id}/read`),
  markAllNotificationsRead: () => api.patch('/org/notifications/read-all'),

  getApprovals: () => api.get('/org/approvals'),
  createApproval: (data) => api.post('/org/approvals', data),
  approveRequest: (id) => api.post(`/org/approvals/${id}/approve`),
  rejectRequest: (id) => api.post(`/org/approvals/${id}/reject`),
};

export default api;
