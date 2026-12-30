const { round2 } = require('./mathUtils');

class InMemoryStore {
  constructor() {
    this.qualityChecks = [];
    this.inventoryLedger = [];
    this.parties = [
      {
        _id: 'p_apex_101',
        name: 'Apex Steel & Alloys Pvt Ltd',
        type: 'BOTH',
        phone: '+91 98201 12345',
        email: 'accounts@apexsteel.com',
        address: 'Plot 42, Industrial Zone 1, Mumbai, MH 400093',
        gstin: '27AAACA1234A1Z5',
        creditLimit: 1000000,
        currentBalance: 377000, // 477900 - 100000 = 377900 -> 377000
        status: 'ACTIVE',
        createdAt: new Date('2026-08-01'),
      },
      {
        _id: 'p_titan_102',
        name: 'Titan Industrial Components',
        type: 'CUSTOMER',
        phone: '+91 98790 54321',
        email: 'purchasing@titanind.com',
        address: 'GIDC Estate, Phase II, Ahmedabad, GJ 382445',
        gstin: '24BBBCT9876B1Z2',
        creditLimit: 750000,
        currentBalance: 160480,
        status: 'ACTIVE',
        createdAt: new Date('2026-08-02'),
      },
      {
        _id: 'p_global_103',
        name: 'Global Precision Machining Ltd',
        type: 'VENDOR',
        phone: '+91 91100 88990',
        email: 'sales@globalprecision.com',
        address: 'Okhla Industrial Area Phase III, New Delhi 110020',
        gstin: '07CCCPG5432C1Z8',
        creditLimit: 500000,
        currentBalance: 0,
        status: 'ACTIVE',
        createdAt: new Date('2026-08-03'),
      },
    ];

    this.products = [
      {
        _id: 'prod_pipe_01',
        productName: 'Heavy Duty Steel Pipes 50mm',
        sku: 'ST-PIPE-50',
        category: 'Steel Tubes',
        unit: 'Pieces',
        stockQuantity: 250,
        unitPrice: 1500,
        minStockLevel: 20,
        createdAt: new Date('2026-08-01'),
      },
      {
        _id: 'prod_sheet_02',
        productName: 'Aluminum Sheets 2mm Grade 6061',
        sku: 'AL-SHEET-2M',
        category: 'Aluminum Sheets',
        unit: 'Metric Ton',
        stockQuantity: 45,
        unitPrice: 85000,
        minStockLevel: 5,
        createdAt: new Date('2026-08-01'),
      },
      {
        _id: 'prod_rod_03',
        productName: 'Industrial Copper Rods 10mm',
        sku: 'CU-ROD-10',
        category: 'Copper Components',
        unit: 'Kg',
        stockQuantity: 1200,
        unitPrice: 680,
        minStockLevel: 100,
        createdAt: new Date('2026-08-01'),
      },
    ];

    this.rawMaterials = [
      {
        _id: 'rm_cr_01',
        materialName: 'Cold Rolled Coil Grade CR-1',
        category: 'Coils & Sheets',
        vendor: 'p_global_103',
        batchNumber: 'BATCH-2026-081',
        unit: 'Metric Ton',
        quantityInStock: 35,
        unitPrice: 62000,
        receivedDate: new Date('2026-07-20'),
        notes: 'Passed quality check & hardness test',
        createdAt: new Date('2026-07-20'),
      },
      {
        _id: 'rm_brass_02',
        materialName: 'Brass Billets Grade A',
        category: 'Non-Ferrous Metals',
        vendor: 'p_apex_101',
        batchNumber: 'BATCH-2026-092',
        unit: 'Kg',
        quantityInStock: 500,
        unitPrice: 480,
        receivedDate: new Date('2026-07-25'),
        notes: 'Inward for custom brass forging project',
        createdAt: new Date('2026-07-25'),
      },
    ];

    this.orders = [
      {
        _id: 'ord_101',
        orderNumber: 'INV-2026-0801',
        party: 'p_apex_101',
        orderDate: new Date('2026-08-01'),
        items: [
          {
            product: 'prod_pipe_01',
            productName: 'Heavy Duty Steel Pipes 50mm',
            quantity: 100,
            unitPrice: 1500,
            unit: 'Pieces',
            subtotal: 150000,
          },
        ],
        subtotalAmount: 150000,
        taxRate: 18,
        taxAmount: 27000,
        totalAmount: 177000,
        paidAmount: 100000,
        balanceDue: 77000,
        paymentStatus: 'PARTIAL',
        dispatchNotes: 'Batch #1 shipped via Blue Dart Logistics',
        createdAt: new Date('2026-08-01'),
      },
      {
        _id: 'ord_102',
        orderNumber: 'INV-2026-0810',
        party: 'p_apex_101',
        orderDate: new Date('2026-08-10'),
        items: [
          {
            product: 'prod_sheet_02',
            productName: 'Aluminum Sheets 2mm Grade 6061',
            quantity: 3,
            unitPrice: 85000,
            unit: 'Metric Ton',
            subtotal: 255000,
          },
        ],
        subtotalAmount: 255000,
        taxRate: 18,
        taxAmount: 45900,
        totalAmount: 300900,
        paidAmount: 0,
        balanceDue: 300900,
        paymentStatus: 'UNPAID',
        dispatchNotes: 'Delivered directly to client Factory #2',
        createdAt: new Date('2026-08-10'),
      },
      {
        _id: 'ord_103',
        orderNumber: 'INV-2026-0805',
        party: 'p_titan_102',
        orderDate: new Date('2026-08-05'),
        items: [
          {
            product: 'prod_rod_03',
            productName: 'Industrial Copper Rods 10mm',
            quantity: 200,
            unitPrice: 680,
            unit: 'Kg',
            subtotal: 136000,
          },
        ],
        subtotalAmount: 136000,
        taxRate: 18,
        taxAmount: 24480,
        totalAmount: 160480,
        paidAmount: 0,
        balanceDue: 160480,
        paymentStatus: 'UNPAID',
        dispatchNotes: 'Express transport delivery',
        createdAt: new Date('2026-08-05'),
      },
    ];

    this.payments = [
      {
        _id: 'pay_101',
        receiptNumber: 'RCP-2026-0001',
        party: 'p_apex_101',
        paymentDate: new Date('2026-08-05'),
        entryDate: new Date('2026-08-05'),
        amountPaid: 50000,
        paymentMode: 'BANK_TRANSFER',
        referenceNo: 'NEFT-HDFC-98231',
        allocationType: 'FIFO',
        allocations: [{ order: 'ord_101', orderNumber: 'INV-2026-0801', amountAllocated: 50000 }],
        notes: 'Initial 1st installment payment received',
        createdAt: new Date('2026-08-05'),
      },
      {
        _id: 'pay_102',
        receiptNumber: 'RCP-2026-0002',
        party: 'p_apex_101',
        paymentDate: new Date('2026-08-12'),
        entryDate: new Date('2026-08-12'),
        amountPaid: 50000,
        paymentMode: 'UPI',
        referenceNo: 'UPI-ICICI-44321',
        allocationType: 'FIFO',
        allocations: [{ order: 'ord_101', orderNumber: 'INV-2026-0801', amountAllocated: 50000 }],
        notes: 'Second partial payment received via UPI',
        createdAt: new Date('2026-08-12'),
      },
    ];

    this.transactions = [];
    this.historicalBills = [];
    this.orgMembers = [
      {
        _id: 'mem_owner_001',
        tenant_id: 'ten_default_001',
        user_id: 'usr_admin_default',
        full_name: 'Sahajo Administrator',
        email: 'admin@sahajo.com',
        phone: '+91 98201 12345',
        role: 'owner',
        custom_permissions: {
          can_create_bill: true,
          can_edit_bill: true,
          can_delete_bill: true,
          can_edit_stock: true,
          can_view_reports: true,
          can_manage_staff: true,
          can_manage_billing: true,
        },
        quick_pin_hash: '',
        is_active: true,
        last_login_at: new Date(),
        created_at: new Date(),
      },
    ];
    this.subscriptionInvoices = [];
    this.auditLogs = [];
    this.notifications = [
      {
        _id: 'notif_welcome_001',
        tenant_id: 'ten_default_001',
        category: 'system',
        priority: 'medium',
        title: 'Welcome to Sahajo Enterprise',
        message: 'Your multi-tenant workspace, team RBAC, GST billing, and audit logs are active.',
        action_url: '/dashboard/settings/billing',
        is_read: false,
        created_at: new Date(),
      },
    ];
    this.approvalRequests = [];

    // Initialize in-memory users array with pbkdf2 compatible hashes
    const crypto = require('crypto');
    const pbkdf2 = (pwd, s) => crypto.pbkdf2Sync(pwd, s, 1000, 64, 'sha512').toString('hex');
    const adminSalt = 'admin_default_salt_2026';
    const superSalt = 'super_admin_salt_2026';

    const defaultTenantId = 'ten_default_001';

    this.plans = [
      {
        _id: 'plan_trial',
        plan_code: 'TRIAL',
        name: 'Trial Pack',
        price: 0,
        is_custom_pricing: false,
        is_popular: false,
        duration_days: 15,
        billing_cycle: 'monthly',
        max_users: 1,
        enabled_features: ['DISPATCH', 'PAYMENTS', 'INVENTORY', 'PARTIES'],
        features: ['15-Day Free Trial', 'Core Dispatch & Tax Invoices', 'Party Ledger (Bahi-Khata)', '1 User (Owner Only)'],
        is_active: true,
      },
      {
        _id: 'plan_basic',
        plan_code: 'BASIC',
        name: 'Basic Plan',
        price: 3000,
        is_custom_pricing: false,
        is_popular: false,
        duration_days: 30,
        billing_cycle: 'monthly',
        max_users: 2,
        enabled_features: ['DISPATCH', 'PAYMENTS', 'INVENTORY', 'PARTIES', 'REPORTS'],
        features: ['Core ERP / POS / Inventory', 'Dispatch Invoices & GST Bills', 'Party Ledger & Passbook Exports', 'Up to 2 Staff Users'],
        is_active: true,
      },
      {
        _id: 'plan_standard',
        plan_code: 'STANDARD',
        name: 'Standard Plan',
        price: 5000,
        is_custom_pricing: false,
        is_popular: true,
        duration_days: 30,
        billing_cycle: 'monthly',
        max_users: 5,
        enabled_features: ['DISPATCH', 'PAYMENTS', 'INVENTORY', 'PARTIES', 'REPORTS', 'APPROVALS', 'PAYMENT_PROOF', 'QC_PASS', 'MULTI_BRANCH', 'AI_COPILOT', 'AI_OCR'],
        features: ['Everything in Basic', 'Maker-Checker Approvals Inbox', 'Payment Proof Validation (UTR / Slip)', 'QC Pass & Return Inspection', 'Multi-Branch / Warehouse Stock', 'Up to 5 Staff Users'],
        is_active: true,
      },
      {
        _id: 'plan_custom',
        plan_code: 'CUSTOM',
        name: 'Custom Build',
        price: 0,
        is_custom_pricing: true,
        is_popular: false,
        duration_days: 365,
        billing_cycle: 'yearly',
        max_users: 999,
        enabled_features: ['DISPATCH', 'PAYMENTS', 'INVENTORY', 'PARTIES', 'REPORTS', 'APPROVALS', 'PAYMENT_PROOF', 'QC_PASS', 'MULTI_BRANCH', 'CUSTOM_WORKFLOWS', 'AI_COPILOT', 'AI_OCR'],
        features: ['Custom Modules & Workflows', 'Unlimited / Custom Staff Users', 'Dedicated Aevyom Support Team', 'Custom ERP & API Integrations'],
        is_active: true,
      },
    ];

    const now = new Date();
    const plusDays = (d) => new Date(now.getTime() + d * 86400000);
    const minusDays = (d) => new Date(now.getTime() - d * 86400000);

    this.tenants = [
      {
        _id: defaultTenantId,
        company_name: 'Harsh Enterprise',
        owner_name: 'Sahajo Administrator',
        email: 'admin@sahajo.com',
        phone: '+91 98201 12345',
        gst_number: '27AAACS1234A1Z5',
        city_state: 'Mumbai, Maharashtra',
        status: 'active',
        plan_code: 'STANDARD',
        subscription_status: 'ACTIVE',
        max_users: 5,
        enabled_features: ['DISPATCH', 'PAYMENTS', 'INVENTORY', 'PARTIES', 'REPORTS', 'APPROVALS', 'PAYMENT_PROOF', 'QC_PASS', 'MULTI_BRANCH', 'AI_COPILOT', 'AI_OCR'],
        created_at: minusDays(45),
      },
      {
        _id: 'ten_bharat_002',
        company_name: 'Bharat Forge & Castings',
        owner_name: 'Rajesh Sharma',
        email: 'rajesh@bharatforge.in',
        phone: '+91 98112 34567',
        gst_number: '07AAACB5678B1Z2',
        city_state: 'Faridabad, Haryana',
        status: 'expiring_soon',
        created_at: minusDays(26),
      },
      {
        _id: 'ten_kaveri_003',
        company_name: 'Kaveri Polymers Pvt Ltd',
        owner_name: 'Suresh Patel',
        email: 'suresh@kaveripolymers.com',
        phone: '+91 98795 43210',
        gst_number: '24AAACK9988C1Z9',
        city_state: 'Ahmedabad, Gujarat',
        status: 'trial',
        created_at: minusDays(5),
      },
    ];

    this.subscriptions = [
      {
        _id: 'sub_001',
        tenant_id: defaultTenantId,
        plan_id: 'plan_standard',
        plan_code: 'STANDARD',
        subscription_status: 'ACTIVE',
        max_users: 5,
        amount_paid: 5000,
        start_date: minusDays(15),
        renewal_date: plusDays(45),
        grace_period_days: 3,
        payment_status: 'paid',
        payment_mode: 'Bank Transfer',
        transaction_ref: 'NEFT-8849201',
        notes: 'Annual enterprise client',
      },
      {
        _id: 'sub_002',
        tenant_id: 'ten_bharat_002',
        plan_id: 'plan_basic',
        amount_paid: 4999,
        start_date: minusDays(26),
        renewal_date: plusDays(4),
        grace_period_days: 3,
        payment_status: 'paid',
        payment_mode: 'UPI',
        transaction_ref: 'UPI-4429103',
        notes: 'Due in 4 days',
      },
      {
        _id: 'sub_003',
        tenant_id: 'ten_kaveri_003',
        plan_id: 'plan_trial',
        amount_paid: 0,
        start_date: minusDays(5),
        renewal_date: plusDays(9),
        grace_period_days: 3,
        payment_status: 'pending',
        payment_mode: 'Other',
        transaction_ref: 'TRIAL-14D',
        notes: '14-day onboarding trial',
      },
    ];

    this.adminAuditLogs = [
      {
        _id: 'log_001',
        admin_id: 'usr_super_admin',
        admin_email: 'superadmin@sahajo.com',
        tenant_id: defaultTenantId,
        action: 'TENANT_CREATED',
        details: { company_name: 'Harsh Enterprise', plan: 'Enterprise' },
        timestamp: minusDays(45),
      },
    ];

    this.users = [
      {
        _id: 'usr_super_admin',
        name: 'Founder & Super Admin',
        email: 'superadmin@sahajo.com',
        passwordHash: pbkdf2('superadmin123', superSalt),
        salt: superSalt,
        securityCodeHash: pbkdf2('1234', superSalt),
        role: 'super_admin',
        tenant_id: null,
        companyName: 'Sahajo SaaS HQ',
      },
      {
        _id: 'usr_admin_default',
        name: 'Sahajo Administrator',
        email: 'admin@sahajo.com',
        passwordHash: pbkdf2('admin123', adminSalt),
        salt: adminSalt,
        securityCodeHash: pbkdf2('1234', adminSalt),
        role: 'tenant_admin',
        tenant_id: defaultTenantId,
        companyName: 'Harsh Enterprise',
      },
    ];

    // Isolate initial demo records to default admin & default tenant
    this.parties.forEach((p) => {
      p.user = 'usr_admin_default';
      p.tenant_id = defaultTenantId;
    });
    this.products.forEach((p) => {
      p.user = 'usr_admin_default';
      p.tenant_id = defaultTenantId;
    });
    this.rawMaterials.forEach((rm) => {
      rm.user = 'usr_admin_default';
      rm.tenant_id = defaultTenantId;
    });
    this.orders.forEach((o) => {
      o.user = 'usr_admin_default';
      o.tenant_id = defaultTenantId;
    });
    this.payments.forEach((pay) => {
      pay.user = 'usr_admin_default';
      pay.tenant_id = defaultTenantId;
    });
  }
}

const store = new InMemoryStore();
module.exports = store;
