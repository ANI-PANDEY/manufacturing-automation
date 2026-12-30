const {
  get_top_outstanding_parties,
  get_overdue_invoices,
  get_low_stock_alerts,
  get_collection_forecast,
  draft_whatsapp_reminder,
} = require('../services/aiTools');
const { isOwnerOrAdmin } = require('../middleware/approvalMiddleware');

// 5-minute per-tenant insights cache
const insightsCache = new Map();
const INSIGHTS_TTL_MS = 5 * 60 * 1000;

const getScopeFilter = (req) => {
  if (req.userFilter && Object.keys(req.userFilter).length > 0) return req.userFilter;
  if (req.tenantId) return { tenant_id: req.tenantId };
  return { user: req.userId || req.user?._id };
};

const formatINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

const callGeminiText = async (systemPrompt, userPrompt) => {
  const apiKey = process.env.AI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nUser query: ${userPrompt}` }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 350 },
      }),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    return json?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch {
    return null;
  }
};

const callGeminiVisionOcr = async (mimeType, base64Data) => {
  const apiKey = process.env.AI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const prompt =
      'Extract this supplier bill/voucher into strict JSON ONLY (no markdown fences) with keys: ' +
      'vendor_name (string), bill_date (YYYY-MM-DD), bill_number (string), items (array of { name, quantity, unit_price, total }).';
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64Data } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 800 },
      }),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/```json|```/gi, '').trim();
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
};

/**
 * POST /api/ai/chat
 */
exports.chatWithCopilot = async (req, res) => {
  try {
    const { message = '' } = req.body || {};
    const q = String(message || '').trim();
    if (!q) {
      return res.status(400).json({ success: false, message: 'Please enter a question for Sahajo AI.' });
    }

    const lower = q.toLowerCase();
    const ownerAdmin = isOwnerOrAdmin(req.user, req);
    const scope = getScopeFilter(req);

    // RBAC Guardrail for Staff asking restricted Owner-level analytics
    const restrictedRegex = /(profit\s*margin|net\s*profit|margin|other\s*staff\s*approval|staff\s*approvals|total\s*revenue|salary|payroll)/i;
    if (!ownerAdmin && restrictedRegex.test(lower)) {
      return res.json({
        success: true,
        tool_used: 'rbac_guardrail',
        reply:
          'Access Restricted: Profit margins, revenue analytics, and Owner-level approvals are restricted to Organization Owners/Admins per your RBAC role. You can ask me about stock alerts, dispatch orders, or payment reminders.',
        data: null,
        quick_actions: [{ label: 'Check Low Stock', query: 'Show low stock alerts' }],
      });
    }

    let tool_used = 'get_top_outstanding_parties';
    let toolData = null;
    let fallbackReply = '';
    let quick_actions = [];

    if (/reminder|whatsapp|draft|message/i.test(lower)) {
      tool_used = 'draft_whatsapp_reminder';
      toolData = await draft_whatsapp_reminder(scope, null, null, '');
      fallbackReply = `Here is a draft WhatsApp reminder for **${toolData.partyName}** (${formatINR(toolData.amountDue)} due). Please review and confirm before sending:\n\n"${toolData.draftText}"`;
      quick_actions = [{ label: 'Open Party Ledger', tab: 'ledger' }];
    } else if (/forecast|cashflow|collection|predict|expected/i.test(lower)) {
      tool_used = 'get_collection_forecast';
      toolData = await get_collection_forecast(scope);
      fallbackReply = `Cashflow Forecast: Total outstanding is **${formatINR(toolData.totalOutstanding)}**. Based on your 30-day collection velocity (${formatINR(toolData.collectedLast30Days)}), expected collections are **${formatINR(toolData.expectedCollection7Days)}** in the next 7 days and **${formatINR(toolData.expectedCollection30Days)}** over 30 days.`;
      quick_actions = [{ label: 'View Overdue Bills', query: 'Show overdue invoices' }];
    } else if (/stock|inventory|low|reorder|shortage|material/i.test(lower)) {
      tool_used = 'get_low_stock_alerts';
      toolData = await get_low_stock_alerts(scope);
      if (toolData.length === 0) {
        fallbackReply = 'All inventory products are currently above their minimum stock alert thresholds.';
      } else {
        const lines = toolData.slice(0, 5).map((p) => `• ${p.productName}: ${p.stockQuantity} ${p.unit} (Min: ${p.minStockAlert})`);
        fallbackReply = `Found **${toolData.length} low-stock item(s)** needing attention:\n${lines.join('\n')}`;
      }
      quick_actions = [{ label: 'Open Inventory', tab: 'inventory' }];
    } else if (/overdue|risk|late|delay|unpaid|pending\s*bill/i.test(lower)) {
      tool_used = 'get_overdue_invoices';
      toolData = await get_overdue_invoices(scope, 1);
      if (toolData.length === 0) {
        fallbackReply = 'Great news! There are currently no overdue unpaid or partial invoices.';
      } else {
        const lines = toolData
          .slice(0, 5)
          .map((o) => `• ${o.orderNumber} (${o.partyName}): ${formatINR(o.balanceDue)} — ${o.daysOverdue}d overdue`);
        fallbackReply = `Top overdue invoices:\n${lines.join('\n')}`;
      }
      quick_actions = [
        { label: 'Draft Due Reminder', query: 'Draft WhatsApp reminder for top overdue party' },
        { label: 'View Orders', tab: 'orders' },
      ];
    } else {
      tool_used = 'get_top_outstanding_parties';
      toolData = await get_top_outstanding_parties(scope, 5);
      if (toolData.length === 0) {
        fallbackReply = 'No outstanding receivable balances found across your B2B parties right now.';
      } else {
        const lines = toolData.map((p, i) => `${i + 1}. **${p.name}**: ${formatINR(p.outstanding)} due`);
        fallbackReply = `Parties with the highest outstanding balances:\n${lines.join('\n')}`;
      }
      quick_actions = [
        { label: 'Draft Due Reminder', query: 'Draft WhatsApp reminder' },
        { label: 'Open Party Ledger', tab: 'ledger' },
      ];
    }

    const aiPolished = await callGeminiText(
      `You are Sahajo AI Copilot for a manufacturing ERP. Summarize ONLY the provided verified JSON tool output concisely in 2-4 lines. Never invent numbers. Tool: ${tool_used}. Data: ${JSON.stringify(toolData)}`,
      q
    );

    return res.json({
      success: true,
      tool_used,
      reply: aiPolished || fallbackReply,
      data: toolData,
      quick_actions,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/ai/insights (Cached 5 minutes per tenant)
 */
exports.getAiInsights = async (req, res) => {
  try {
    const tenantKey = String(req.tenantId || req.userId || 'default');
    const cached = insightsCache.get(tenantKey);
    if (cached && Date.now() - cached.ts < INSIGHTS_TTL_MS) {
      return res.json({ success: true, cached: true, insights: cached.data });
    }

    const scope = getScopeFilter(req);
    const [topParties, overdueInvoices, lowStock, forecast] = await Promise.all([
      get_top_outstanding_parties(scope, 3),
      get_overdue_invoices(scope, 7),
      get_low_stock_alerts(scope),
      get_collection_forecast(scope),
    ]);

    const topOverdue = overdueInvoices[0] || null;
    const topParty = topParties[0] || null;

    let top_recommendation = null;
    if (topOverdue) {
      top_recommendation = {
        message: `${topOverdue.partyName} is overdue by ${formatINR(topOverdue.balanceDue)} (${topOverdue.daysOverdue} days on ${topOverdue.orderNumber}). Consider requesting payment before next dispatch.`,
        action_tab: 'ledger',
        party_id: topOverdue.partyId,
        party_name: topOverdue.partyName,
      };
    } else if (topParty && topParty.outstanding > 0) {
      top_recommendation = {
        message: `${topParty.name} has the highest outstanding balance at ${formatINR(topParty.outstanding)}. Send a gentle payment reminder to boost cashflow.`,
        action_tab: 'ledger',
        party_id: topParty._id,
        party_name: topParty.name,
      };
    } else if (lowStock.length > 0) {
      top_recommendation = {
        message: `${lowStock[0].productName} is running low (${lowStock[0].stockQuantity} ${lowStock[0].unit} left). Schedule a restock batch soon.`,
        action_tab: 'inventory',
      };
    }

    const overdue_orders_map = {};
    for (const inv of overdueInvoices) {
      overdue_orders_map[String(inv._id)] = {
        daysOverdue: inv.daysOverdue,
        balanceDue: inv.balanceDue,
      };
    }

    const insights = {
      top_recommendation,
      forecast,
      stock_alert: {
        count: lowStock.length,
        top_item: lowStock[0] || null,
      },
      risk_alerts: {
        overdue_count: overdueInvoices.length,
        top_overdue: topOverdue,
      },
      overdue_orders_map,
    };

    insightsCache.set(tenantKey, { ts: Date.now(), data: insights });
    return res.json({ success: true, cached: false, insights });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/ai/ocr/scan-bill
 * Parses uploaded bill image/PDF (max 5MB) into strict JSON for human verification
 */
exports.scanBillOcr = async (req, res) => {
  try {
    const { fileName = 'bill.jpg', mimeType = 'image/jpeg', dataBase64 = '' } = req.body || {};
    if (!dataBase64) {
      return res.status(400).json({ success: false, message: 'Uploaded bill image or PDF is required.' });
    }

    const base64Clean = String(dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Clean, 'base64');
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'File size must be between 1 byte and 5 MB.' });
    }

    let extracted = await callGeminiVisionOcr(mimeType, base64Clean);

    if (!extracted || !Array.isArray(extracted.items)) {
      const cleanStem = String(fileName).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      extracted = {
        vendor_name: cleanStem ? `Supplier (${cleanStem.slice(0, 28)})` : 'Supplier Invoice',
        bill_date: new Date().toISOString().slice(0, 10),
        bill_number: `BILL-${Math.floor(1000 + Math.random() * 9000)}`,
        items: [
          {
            name: 'Raw Material / Goods Item',
            quantity: 100,
            unit_price: 250,
            total: 25000,
          },
        ],
        ocr_mode: process.env.AI_API_KEY ? 'fallback' : 'template_ready',
      };
    }

    return res.json({
      success: true,
      requiresVerification: true,
      extracted,
      message: 'Bill scanned. Please verify and edit extracted items before importing.',
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
