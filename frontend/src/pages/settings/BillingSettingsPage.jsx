import React, { useState, useEffect } from 'react';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import {
  CreditCard,
  AlertTriangle,
  Check,
  Download,
  Building2,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { orgService } from '../../services/api';
import { formatCurrency, formatPDFCurrency } from '../../utils/exportUtils';
import { BRAND } from '../../config/brand';
import { useToast } from '../../components/ToastProvider';

const BillingSettingsPage = () => {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [org, setOrg] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [plans, setPlans] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [usage, setUsage] = useState({
    seatsUsed: 1,
    seatLimit: 5,
    monthlyInvoicesUsed: 0,
    monthlyInvoiceLimit: 500,
    daysRemaining: 0,
  });

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [extraSeats, setExtraSeats] = useState(0);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [processing, setProcessing] = useState(false);

  const [gstForm, setGstForm] = useState({
    company_name: '',
    legal_name: '',
    gst_number: '',
    pan: '',
    state_code: '27',
    address: '',
  });

  const fetchBilling = async () => {
    setLoading(true);
    try {
      const res = await orgService.getBilling();
      if (res.data?.success) {
        setOrg(res.data.organization);
        setSubscription(res.data.subscription);
        setPlans(res.data.plans || []);
        setInvoices(res.data.invoices || []);
        setUsage(res.data.usage || {});
        if (res.data.organization) {
          setGstForm({
            company_name: res.data.organization.company_name || '',
            legal_name: res.data.organization.legal_name || '',
            gst_number: res.data.organization.gst_number || '',
            pan: res.data.organization.pan || '',
            state_code: res.data.organization.state_code || '27',
            address: res.data.organization.address || '',
          });
        }
        if (res.data.plans?.length && !selectedPlanId) {
          setSelectedPlanId(res.data.subscription?.plan_id?._id || res.data.plans[0]._id);
        }
      }
    } catch (err) {
      showToast('Failed to load billing overview', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBilling();
  }, []);

  const handleActivatePlan = async (planIdOverride) => {
    setProcessing(true);
    try {
      const res = await orgService.activatePlan({
        plan_id: planIdOverride || selectedPlanId,
        billing_cycle: billingCycle,
        addon_extra_seats: Number(extraSeats) || 0,
        payment_mode: 'UPI',
      });
      if (res.data?.success) {
        showToast(`Plan activated! GST Invoice ${res.data.invoice?.invoice_number} generated.`, 'success');
        setUpgradeOpen(false);
        fetchBilling();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Activation failed', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleSaveGstProfile = async (e) => {
    e.preventDefault();
    try {
      const res = await orgService.updateOrgProfile(gstForm);
      if (res.data?.success) {
        showToast('Organization GST & billing profile updated', 'success');
        fetchBilling();
      }
    } catch (err) {
      showToast('Failed to update organization profile', 'error');
    }
  };

  const downloadGstInvoicePDF = (inv) => {
    const doc = new jsPDF('p', 'mm', 'a4');
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 36, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(BRAND.legalName.toUpperCase(), 14, 15);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`GSTIN: ${BRAND.gstin}  |  SAC: ${inv.sac_code || BRAND.sacCode}`, 14, 23);
    doc.text(BRAND.address, 14, 29);

    doc.setTextColor(56, 189, 248);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('TAX INVOICE (PAID)', 196, 15, { align: 'right' });
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.text(`Invoice #: ${inv.invoice_number}`, 196, 23, { align: 'right' });
    doc.text(`Date: ${new Date(inv.issued_at).toLocaleDateString('en-IN')}`, 196, 29, { align: 'right' });

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, 42, 182, 28, 2.5, 2.5, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`BILLED TO: ${org?.legal_name || org?.company_name || 'Organization'}`, 18, 50);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Customer GSTIN: ${inv.gstin_customer || 'Unregistered'}  |  State Code: ${inv.state_code || '27'}`, 18, 57);
    doc.text(`Address: ${org?.address || 'N/A'}`, 18, 64);

    doc.autoTable({
      startY: 76,
      margin: { left: 14, right: 14 },
      head: [['Description', 'SAC Code', 'Billing Cycle', 'Taxable Value', 'GST (18%)', 'Total (Rs.)']],
      body: [
        [
          `${BRAND.fullName} — ${inv.plan_name}`,
          inv.sac_code || '998314',
          inv.billing_cycle || 'monthly',
          formatPDFCurrency(inv.subtotal),
          formatPDFCurrency((inv.cgst_amount || 0) + (inv.sgst_amount || 0) + (inv.igst_amount || 0)),
          formatPDFCurrency(inv.total_amount),
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [14, 116, 144], textColor: [255, 255, 255], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5 },
    });

    const y = (doc.lastAutoTable?.finalY || 110) + 10;
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(114, y, 82, 36, 2.5, 2.5, 'FD');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Taxable Subtotal:', 118, y + 8);
    doc.text(formatPDFCurrency(inv.subtotal), 192, y + 8, { align: 'right' });

    if (inv.igst_amount > 0) {
      doc.text('IGST (18%):', 118, y + 15);
      doc.text(formatPDFCurrency(inv.igst_amount), 192, y + 15, { align: 'right' });
    } else {
      doc.text('CGST (9%):', 118, y + 14);
      doc.text(formatPDFCurrency(inv.cgst_amount), 192, y + 14, { align: 'right' });
      doc.text('SGST (9%):', 118, y + 20);
      doc.text(formatPDFCurrency(inv.sgst_amount), 192, y + 20, { align: 'right' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Grand Total:', 118, y + 30);
    doc.text(formatPDFCurrency(inv.total_amount), 192, y + 30, { align: 'right' });

    doc.save(`${inv.invoice_number}.pdf`);
  };

  if (loading) {
    return <p className="text-xs text-slate-400 p-6">Loading billing & GST details...</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-indigo-500" />
            <span>Plan, Renewal & GST Billing</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage your Sahajo subscription, seat add-ons, and download GST-compliant tax invoices.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setUpgradeOpen(true)}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-black shadow-lg cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>Upgrade / Renew Plan</span>
        </button>
      </div>

      {/* Warning Banner when expiring <= 7 days */}
      {usage.daysRemaining <= 7 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-bold text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>
              {usage.daysRemaining < 0
                ? 'Your plan is in Grace Period / Expired. Renew immediately to avoid read-only lock.'
                : `Your plan expires in ${usage.daysRemaining} day(s). Renew now to ensure uninterrupted operations.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-black cursor-pointer shrink-0"
          >
            Renew Now
          </button>
        </div>
      )}

      {/* Active Plan & Usage Meters */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase text-slate-400">Active Plan</span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              {org?.status || 'active'}
            </span>
          </div>
          <h2 className="text-2xl font-black text-slate-900 dark:text-white">
            {subscription?.plan_id?.name || 'Starter'}
          </h2>
          <p className="text-xs text-slate-500 font-mono">
            Renews on{' '}
            {subscription?.renewal_date
              ? new Date(subscription.renewal_date).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })
              : 'N/A'}{' '}
            ({usage.daysRemaining}d left)
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-500">Staff Seats Used</span>
            <span className="text-slate-900 dark:text-white font-mono">
              {usage.seatsUsed} / {usage.seatLimit}
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-500 rounded-full"
              style={{ width: `${Math.min(100, Math.round((usage.seatsUsed / Math.max(usage.seatLimit, 1)) * 100))}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-400">Includes base plan seats + purchased add-on seats</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-500">Monthly Invoices</span>
            <span className="text-slate-900 dark:text-white font-mono">
              {usage.monthlyInvoicesUsed} / {usage.monthlyInvoiceLimit}
            </span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-500 rounded-full"
              style={{
                width: `${Math.min(100, Math.round((usage.monthlyInvoicesUsed / Math.max(usage.monthlyInvoiceLimit, 1)) * 100))}%`,
              }}
            />
          </div>
          <p className="text-[11px] text-slate-400">Resets on the 1st of every month</p>
        </div>
      </div>

      {/* Organization GST Profile */}
      <form
        onSubmit={handleSaveGstProfile}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
          <Building2 className="w-4 h-4 text-indigo-500" />
          <span>Organization GST & Billing Details (For Tax Invoices)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">Company Name</label>
            <input
              value={gstForm.company_name}
              onChange={(e) => setGstForm({ ...gstForm, company_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">Customer GSTIN</label>
            <input
              value={gstForm.gst_number}
              onChange={(e) => setGstForm({ ...gstForm, gst_number: e.target.value.toUpperCase() })}
              placeholder="27AAACA1234A1Z5"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              State Code (27 = Maharashtra CGST+SGST, Other = IGST)
            </label>
            <input
              value={gstForm.state_code}
              onChange={(e) => setGstForm({ ...gstForm, state_code: e.target.value })}
              maxLength={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
            />
          </div>
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-bold cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save GST Profile</span>
        </button>
      </form>

      {/* GST Invoices Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-black text-slate-900 dark:text-white">GST Subscription Invoices</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Plan & Cycle</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Taxable</th>
                <th className="py-3 px-4">GST (18%)</th>
                <th className="py-3 px-4">Total</th>
                <th className="py-3 px-4 text-right">PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No subscription invoices generated yet. Upgrade or renew a plan to generate a GST invoice.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv._id || inv.invoice_number} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      {inv.invoice_number}
                    </td>
                    <td className="py-3 px-4 font-semibold">{inv.plan_name} ({inv.billing_cycle})</td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {new Date(inv.issued_at).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-3 px-4 font-mono">{formatCurrency(inv.subtotal)}</td>
                    <td className="py-3 px-4 font-mono">
                      {formatCurrency((inv.cgst_amount || 0) + (inv.sgst_amount || 0) + (inv.igst_amount || 0))}
                    </td>
                    <td className="py-3 px-4 font-mono font-black">{formatCurrency(inv.total_amount)}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => downloadGstInvoicePDF(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>GST PDF</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Upgrade / Renewal Modal */}
      {upgradeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  Choose Plan & Add-On Staff Seats
                </h3>
                <p className="text-[11px] text-slate-500">18% GST invoice generated automatically upon activation</p>
              </div>
              <button
                type="button"
                onClick={() => setUpgradeOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Billing Cycle Toggle + Extra Seats */}
              <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                      billingCycle === 'monthly' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('yearly')}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                      billingCycle === 'yearly' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Yearly (2 Months Free)
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <label className="font-bold text-slate-600 dark:text-slate-300">Extra Staff Seats:</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={extraSeats}
                    onChange={(e) => setExtraSeats(e.target.value)}
                    className="w-16 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-center"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {plans.map((p) => {
                  const price = billingCycle === 'yearly' ? p.price * 10 : p.price;
                  return (
                    <div
                      key={p._id}
                      className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-2">
                        <h4 className="font-black text-sm text-slate-900 dark:text-white">{p.name}</h4>
                        <p className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                          {formatCurrency(price)}
                          <span className="text-[11px] font-normal text-slate-500">/{billingCycle}</span>
                        </p>
                        <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-2.5 py-1.5">
                          With this activation, you&apos;ll get up to {p.max_users || 5} users.
                        </p>
                        <ul className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          {(p.features || []).map((f, idx) => (
                            <li key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        disabled={processing}
                        onClick={() => handleActivatePlan(p._id)}
                        className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer"
                      >
                        {processing ? 'Activating...' : `Activate ${p.name}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BillingSettingsPage;
