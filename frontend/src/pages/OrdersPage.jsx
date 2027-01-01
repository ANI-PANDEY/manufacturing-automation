import React, { useState, useEffect } from 'react';
import { ShoppingBag, Plus, Search, Filter, CheckCircle2, Clock, AlertCircle, Eye, Download, FileText, Trash2, ShieldAlert, FileSpreadsheet, Edit3, Truck, ShieldCheck } from 'lucide-react';
import { orderService, orgService, qcService } from '../services/api';
import { formatCurrency } from '../utils/exportUtils';
import ViewInvoiceModal from '../components/ViewInvoiceModal';
import QcPassedBillModal from '../components/QcPassedBillModal';
import CreateOrderModal from '../components/CreateOrderModal';
import DataMigrationModal from '../components/DataMigrationModal';
import { usePermissions } from '../hooks/usePermissions';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ToastProvider';
import { useLanguage } from '../context/LanguageContext';

const OrdersPage = ({ onOpenOrderModal, refreshTrigger }) => {
  const { hasPermission, activeName, activeStaff } = usePermissions();
  const { user } = useAuth();
  const activeRole = String(activeStaff?.role || user?.memberRole || user?.role || '').toUpperCase();
  const isOwnerOrAdmin = activeStaff
    ? ['OWNER', 'ADMIN'].includes(activeRole)
    : user?.role === 'super_admin' ||
      (user?.role === 'tenant_admin' && (!user?.memberRole || ['OWNER', 'ADMIN'].includes(activeRole))) ||
      ['OWNER', 'ADMIN'].includes(activeRole);
  const { showToast } = useToast();
  const { t } = useLanguage();
  const [orders, setOrders] = useState([]);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);

  // Migration modal state
  const [isMigrationModalOpen, setIsMigrationModalOpen] = useState(false);

  // View Bill Modal state
  const [selectedOrderForBill, setSelectedOrderForBill] = useState(null);
  const [isBillModalOpen, setIsBillModalOpen] = useState(false);

  // Delete Invoice Modal state
  const [orderToDelete, setOrderToDelete] = useState(null);
  const [orderToEdit, setOrderToEdit] = useState(null);
  const [qcBillOrder, setQcBillOrder] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteSuccessMsg, setDeleteSuccessMsg] = useState('');

  useEffect(() => {
    fetchOrders();
  }, [paymentStatusFilter, refreshTrigger]);

  const fetchOrders = async () => {
    try {
      setLoading(true);
      const params = {};
      if (paymentStatusFilter) params.paymentStatus = paymentStatusFilter;

      const res = await orderService.getAll(params);
      if (res.data?.success) {
        setOrders(res.data.orders || []);
      }
    } catch (err) {
      console.error('Error loading orders:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenBillModal = (order) => {
    setSelectedOrderForBill(order);
    setIsBillModalOpen(true);
  };

  const handleMarkDispatched = async (ord) => {
    try {
      const res = await orderService.dispatch(ord._id, {});
      if (res.data?.success) {
        showToast(res.data.message || 'Gate Pass generated & marked Dispatched.', 'success');
        fetchOrders();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'QC Pass required before shipment', 'error');
    }
  };

  const handleToggleOrderQc = async (ord, checked) => {
    try {
      const res = await qcService.togglePreDispatch(ord._id, checked);
      if (res.data?.success) {
        showToast(res.data.message || (checked ? 'Sent to Pre-Dispatch QC' : 'QC marked Not Required'), 'info');
        fetchOrders();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update QC requirement', 'error');
    }
  };

  const handleDeleteOrderConfirm = async () => {
    if (!orderToDelete) return;

    // Stage 7: Maker-Checker Approval Workflow when staff lacks can_delete_bill permission
    if (!hasPermission('can_delete_bill')) {
      try {
        setDeleteLoading(true);
        await orgService.createApproval({
          action_type: 'DELETE_INVOICE',
          entity_type: 'invoice',
          entity_id: orderToDelete._id,
          requested_by_name: activeName,
          payload: { orderNumber: orderToDelete.orderNumber, totalAmount: orderToDelete.totalAmount },
        });
        showToast(`Approval request sent to Admin to delete #${orderToDelete.orderNumber}`, 'info');
        setOrderToDelete(null);
        setIsBillModalOpen(false);
      } catch (err) {
        showToast(err.response?.data?.message || 'Failed to submit approval request', 'error');
      } finally {
        setDeleteLoading(false);
      }
      return;
    }

    try {
      setDeleteLoading(true);
      const res = await orderService.delete(orderToDelete._id);
      if (res.data?.success) {
        setDeleteSuccessMsg(res.data.message || 'Invoice deleted successfully');
        setTimeout(() => {
          setDeleteSuccessMsg('');
          setOrderToDelete(null);
          setIsBillModalOpen(false);
          fetchOrders();
        }, 800);
      }
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        (err.response?.status === 404
          ? 'Backend route not found. Please restart server (npm run dev) to apply new API endpoints.'
          : err.message || 'Failed to delete order');
      alert(msg);
    } finally {
      setDeleteLoading(false);
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      (o.party?.name && o.party.name.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 border border-sky-500/25 p-5 sm:p-6 rounded-3xl shadow-xl">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="bg-white/15 text-white font-extrabold text-[10px] px-2.5 py-1 rounded-full border border-white/20 uppercase tracking-wider whitespace-nowrap">
              Dispatch &amp; Billing
            </span>
            <span className="bg-white/15 text-white text-[11px] font-mono font-bold px-2.5 py-1 rounded-full border border-white/15 whitespace-nowrap">
              Tax Invoices (GST Compliant)
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-black text-white flex items-start gap-2.5">
            <ShoppingBag className="w-5 h-5 text-sky-400 shrink-0 mt-1" />
            <span>B2B Dispatch Orders &amp; Tax Invoices</span>
          </h2>
          <p className="hidden sm:block text-xs text-slate-300 leading-relaxed">
            Track outward sales dispatches, view complete bill details, or delete &amp; restore stock for erroneous bills
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0 w-full lg:w-auto">
          <button
            onClick={() => setIsMigrationModalOpen(true)}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center space-x-2 bg-white/10 hover:bg-white/20 text-white backdrop-blur-md px-4 py-2.5 rounded-2xl text-xs font-extrabold border border-white/20 transition transform hover:-translate-y-0.5 active:scale-95 shadow-sm"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{t('importPastBillsBtn')}</span>
          </button>

          <button
            onClick={onOpenOrderModal}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-500 hover:to-blue-500 text-white px-5 py-2.5 rounded-2xl text-xs font-extrabold shadow-lg shadow-sky-600/30 transition transform hover:-translate-y-0.5 active:scale-95 border border-sky-400/30 whitespace-nowrap"
          >
            <span>Create New Dispatch Invoice</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Search Order Number or Party Name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-bold whitespace-nowrap">Payment Status:</span>
          <select
            value={paymentStatusFilter}
            onChange={(e) => setPaymentStatusFilter(e.target.value)}
            className="min-w-[140px] flex-1 sm:flex-none min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-bold rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="">All Orders</option>
            <option value="UNPAID">UNPAID</option>
            <option value="PARTIAL">PARTIAL</option>
            <option value="PAID">PAID</option>
          </select>
        </div>
      </div>

      {/* Mobile Card View (< 768px) */}
      <div className="md:hidden space-y-3">
        {filteredOrders.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-400">
            No dispatch orders found matching criteria.
          </div>
        ) : (
          filteredOrders.map((ord) => (
            <div
              key={ord._id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 space-y-3 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <button
                    onClick={() => handleOpenBillModal(ord)}
                    className="font-mono text-sm font-black text-sky-600 dark:text-sky-400 flex items-center gap-1.5"
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    <span className="truncate">{ord.orderNumber}</span>
                  </button>
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">
                    {ord.party?.name || 'N/A'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {new Date(ord.orderDate).toLocaleDateString('en-IN')} • {ord.dispatchBranch || 'Main Plant'}
                  </p>
                </div>
                <span
                  className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${
                    ord.approvalStatus === 'PENDING_APPROVAL'
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                      : ord.approvalStatus === 'REJECTED'
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                      : ord.paymentStatus === 'PAID'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : ord.paymentStatus === 'PARTIAL'
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                  }`}
                >
                  {ord.approvalStatus === 'PENDING_APPROVAL'
                    ? 'Pending Approval'
                    : ord.approvalStatus === 'REJECTED'
                    ? 'Rejected'
                    : ord.paymentStatus}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/60 rounded-2xl p-2.5 text-center text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 block">Total</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">{formatCurrency(ord.totalAmount)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-emerald-500 block">Paid</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatCurrency(ord.paidAmount)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-amber-500 block">Due</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">{formatCurrency(ord.balanceDue)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  {ord.pre_dispatch_qc_status === 'PASSED' ? (
                    <span className="inline-flex text-[10px] font-black px-2 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                      QC Passed {ord.qc_certificate_number ? `(${ord.qc_certificate_number})` : ''}
                    </span>
                  ) : ord.requires_qc ? (
                    <span className="inline-flex text-[10px] font-black px-2 py-0.5 rounded-full border bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30">
                      {ord.pre_dispatch_qc_status === 'FAILED' ? 'QC Failed' : 'QC Pending'}
                    </span>
                  ) : (
                    <span className="inline-flex text-[10px] font-bold px-2 py-0.5 rounded-full border bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700">
                      QC Not Required
                    </span>
                  )}
                </div>

                {ord.dispatched_status !== 'DISPATCHED' &&
                  ord.pre_dispatch_qc_status !== 'PASSED' &&
                  ord.approvalStatus !== 'PENDING_APPROVAL' &&
                  ord.approvalStatus !== 'REJECTED' && (
                    <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(ord.requires_qc)}
                        onChange={(e) => handleToggleOrderQc(ord, e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600"
                      />
                      <span>Send for QC</span>
                    </label>
                  )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  onClick={() => handleMarkDispatched(ord)}
                  disabled={(ord.requires_qc && ord.pre_dispatch_qc_status !== 'PASSED') || ord.dispatched_status === 'DISPATCHED'}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold px-3 rounded-xl disabled:opacity-40"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{ord.dispatched_status === 'DISPATCHED' ? 'Dispatched' : 'Gate Pass'}</span>
                </button>
                {ord.pre_dispatch_qc_status === 'PASSED' && (
                  <button
                    onClick={() => setQcBillOrder(ord)}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/50 text-xs font-bold px-3 rounded-xl"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>QC Bill</span>
                  </button>
                )}
                <button
                  onClick={() => handleOpenBillModal(ord)}
                  disabled={ord.approvalStatus === 'PENDING_APPROVAL' || ord.approvalStatus === 'REJECTED'}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/50 text-xs font-bold px-3 rounded-xl disabled:opacity-40"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Bill</span>
                </button>
                {(isOwnerOrAdmin || ord.approvalStatus === 'PENDING_APPROVAL' || ord.approvalStatus === 'REJECTED' || ord.approvalStatus === 'DRAFT') && (
                  <button
                    onClick={() => setOrderToEdit(ord)}
                    className="min-h-[42px] inline-flex items-center justify-center bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 text-xs font-bold px-3 rounded-xl"
                    title="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => setOrderToDelete(ord)}
                  className="min-h-[42px] px-3 rounded-xl text-rose-500 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/40"
                  title="Delete"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Orders Table (>= 768px) */}
      <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl overflow-hidden">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full min-w-[800px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-800">
                <th className="py-4 px-4">Order Ref #</th>
                <th className="py-4 px-4">Dispatch Date</th>
                <th className="py-4 px-4">Party / Customer</th>
                <th className="py-4 px-4">Dispatch Branch</th>
                <th className="py-4 px-4 text-right">Subtotal</th>
                <th className="py-4 px-4 text-right">GST (18%)</th>
                <th className="py-4 px-4 text-right">Total Amount</th>
                <th className="py-4 px-4 text-right">Paid Amount</th>
                <th className="py-4 px-4 text-right">Balance Due</th>
                <th className="py-4 px-4">Status</th>
                <th className="py-4 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan="11" className="text-center py-12 text-slate-400">
                    No dispatch orders found matching criteria.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((ord) => (
                  <tr key={ord._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition group">
                    <td className="py-4 px-4 font-mono font-extrabold text-sky-600 dark:text-sky-400">
                      <button
                        onClick={() => handleOpenBillModal(ord)}
                        className="hover:underline flex items-center space-x-1"
                        title="Click to view full Tax Invoice Bill"
                      >
                        <FileText className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span>{ord.orderNumber}</span>
                      </button>
                    </td>
                    <td className="py-4 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {new Date(ord.orderDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-4 px-4 font-bold text-slate-900 dark:text-white">
                      <div>{ord.party?.name || 'N/A'}</div>
                      {ord.party?.phone && (
                        <div className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                          +91 {ord.party.phone.replace(/\D/g, '').slice(-10)}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      <span className="inline-flex items-center whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
                        {ord.dispatchBranch || 'Main Plant'}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right font-mono text-slate-500 dark:text-slate-400">
                      {formatCurrency(ord.subtotalAmount)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono text-slate-500 dark:text-slate-400">
                      {formatCurrency(ord.taxAmount)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono font-black text-slate-900 dark:text-white">
                      {formatCurrency(ord.totalAmount)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(ord.paidAmount)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono font-bold text-amber-600 dark:text-amber-400 bg-slate-50/50 dark:bg-slate-950/50">
                      {formatCurrency(ord.balanceDue)}
                    </td>
                    <td className="py-4 px-4">
                      {ord.approvalStatus === 'PENDING_APPROVAL' ? (
                        <span className="inline-flex whitespace-nowrap text-[10px] font-black px-2.5 py-1 rounded-full border bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30">
                          Pending Owner Approval
                        </span>
                      ) : ord.approvalStatus === 'REJECTED' ? (
                        <div className="space-y-1">
                          <span className="inline-flex whitespace-nowrap text-[10px] font-black px-2.5 py-1 rounded-full border bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30">
                            Rejected
                          </span>
                          {ord.rejectionReason && (
                            <p className="text-[10px] text-rose-500 max-w-[160px] truncate" title={ord.rejectionReason}>
                              {ord.rejectionReason}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span
                          className={`text-[10px] font-black px-2.5 py-1 rounded-full border ${
                            ord.paymentStatus === 'PAID'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : ord.paymentStatus === 'PARTIAL'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {ord.paymentStatus}
                        </span>
                      )}
                      <div className="mt-1 space-y-1">
                        {ord.pre_dispatch_qc_status === 'PASSED' ? (
                          <div>
                            <span className="inline-flex whitespace-nowrap text-[9px] font-black px-2 py-0.5 rounded-full border bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                              QC Passed {ord.qc_certificate_number ? `(${ord.qc_certificate_number})` : ''}
                            </span>
                            {ord.pre_dispatch_qc_by && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-0.5">
                                QC by {ord.pre_dispatch_qc_by}
                              </div>
                            )}
                          </div>
                        ) : ord.requires_qc ? (
                          <span
                            className={`inline-flex whitespace-nowrap text-[9px] font-black px-2 py-0.5 rounded-full border ${
                              ord.pre_dispatch_qc_status === 'FAILED'
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                            }`}
                          >
                            {ord.pre_dispatch_qc_status === 'FAILED' ? 'QC Failed' : 'QC Pending'}
                          </span>
                        ) : (
                          <span className="inline-flex whitespace-nowrap text-[9px] font-bold px-2 py-0.5 rounded-full border bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700">
                            QC Not Required
                          </span>
                        )}

                        {ord.dispatched_status !== 'DISPATCHED' &&
                          ord.pre_dispatch_qc_status !== 'PASSED' &&
                          ord.approvalStatus !== 'PENDING_APPROVAL' &&
                          ord.approvalStatus !== 'REJECTED' && (
                            <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none pt-0.5">
                              <input
                                type="checkbox"
                                checked={Boolean(ord.requires_qc)}
                                onChange={(e) => handleToggleOrderQc(ord, e.target.checked)}
                                className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500"
                              />
                              <span>Send for QC</span>
                            </label>
                          )}
                      </div>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="flex items-center justify-center space-x-2">
                        <button
                          onClick={() => handleMarkDispatched(ord)}
                          disabled={(ord.requires_qc && ord.pre_dispatch_qc_status !== 'PASSED') || ord.dispatched_status === 'DISPATCHED'}
                          className="inline-flex items-center space-x-1 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 text-xs font-bold px-2.5 py-1.5 rounded-xl transition transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                          title={
                            ord.dispatched_status === 'DISPATCHED'
                              ? 'Already Dispatched'
                              : ord.requires_qc && ord.pre_dispatch_qc_status !== 'PASSED'
                              ? 'QC Pass required before shipment'
                              : 'Mark Dispatched / Gate Pass'
                          }
                        >
                          <Truck className="w-3.5 h-3.5 text-emerald-500" />
                          <span>{ord.dispatched_status === 'DISPATCHED' ? 'Dispatched' : 'Gate Pass'}</span>
                        </button>

                        {ord.pre_dispatch_qc_status === 'PASSED' && (
                          <button
                            onClick={() => setQcBillOrder(ord)}
                            className="inline-flex items-center space-x-1 bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/40 dark:hover:bg-teal-900/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/50 text-xs font-bold px-2.5 py-1.5 rounded-xl transition transform active:scale-95 cursor-pointer"
                            title="View & Print QC Passed Bill"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-teal-500" />
                            <span>QC Bill</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenBillModal(ord)}
                          disabled={ord.approvalStatus === 'PENDING_APPROVAL' || ord.approvalStatus === 'REJECTED'}
                          className="inline-flex items-center space-x-1 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/50 text-xs font-bold px-2.5 py-1.5 rounded-xl transition transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                          title={
                            ord.approvalStatus === 'PENDING_APPROVAL'
                              ? 'Gate pass / bill printing disabled until Owner approves'
                              : 'View Full Bill & Goods Items Breakdown'
                          }
                        >
                          <Eye className="w-3.5 h-3.5 text-sky-500" />
                          <span>View Bill</span>
                        </button>

                        {(isOwnerOrAdmin || ord.approvalStatus === 'PENDING_APPROVAL' || ord.approvalStatus === 'REJECTED' || ord.approvalStatus === 'DRAFT') && (
                          <button
                            onClick={() => setOrderToEdit(ord)}
                            className="inline-flex items-center space-x-1 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 text-xs font-bold px-2.5 py-1.5 rounded-xl transition transform active:scale-95 cursor-pointer"
                            title="Edit Dispatch Invoice"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-amber-500" />
                            <span>Edit</span>
                          </button>
                        )}

                        <button
                          onClick={() => setOrderToDelete(ord)}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                          title="Delete / Cancel Invoice Bill"
                        >
                          <Trash2 className="w-4 h-4 text-slate-400 hover:text-rose-500" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {orderToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-500">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Cancel & Delete Invoice Bill?</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Are you sure you want to delete invoice <strong className="text-slate-900 dark:text-white">{orderToDelete.orderNumber}</strong>?
              </p>
              <div className="mt-3 bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl text-[11px] text-slate-600 dark:text-slate-300 space-y-1 text-left border border-slate-200/80 dark:border-slate-800">
                <p>• <strong>Stock Quantity</strong> will be automatically restored for all goods items in this bill.</p>
                <p>• <strong>Party Balance</strong> will be adjusted to remove the bill amount.</p>
              </div>
            </div>

            {deleteSuccessMsg && (
              <p className="text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/50">
                {deleteSuccessMsg}
              </p>
            )}

            <div className="flex justify-center space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setOrderToDelete(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteOrderConfirm}
                disabled={deleteLoading}
                className="bg-rose-600 hover:bg-rose-500 text-white px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-lg shadow-rose-600/30 transition disabled:opacity-50"
              >
                {deleteLoading ? 'Deleting...' : 'Confirm Delete Bill'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Dispatch Modal */}
      <CreateOrderModal
        isOpen={Boolean(orderToEdit)}
        onClose={() => setOrderToEdit(null)}
        editOrder={orderToEdit}
        onSuccess={() => {
          setOrderToEdit(null);
          fetchOrders();
          showToast('Dispatch invoice updated successfully!', 'success');
        }}
      />

      {/* Global Invoice / Bill Viewer Modal */}
      <ViewInvoiceModal
        isOpen={isBillModalOpen}
        onClose={() => setIsBillModalOpen(false)}
        order={selectedOrderForBill}
        onDeleteOrder={(ord) => setOrderToDelete(ord)}
      />

      {/* QC Passed Certificate / Bill Modal */}
      <QcPassedBillModal
        isOpen={Boolean(qcBillOrder)}
        onClose={() => setQcBillOrder(null)}
        orderOrQc={qcBillOrder}
      />

      {/* Historical Orders Migration Modal */}
      <DataMigrationModal
        isOpen={isMigrationModalOpen}
        onClose={() => setIsMigrationModalOpen(false)}
        initialModule="orders"
        onSuccess={fetchOrders}
      />
    </div>
  );
};

export default OrdersPage;
