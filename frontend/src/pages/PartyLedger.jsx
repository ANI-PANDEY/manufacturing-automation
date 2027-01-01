import React, { useState, useEffect } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Calendar,
  CreditCard,
  Search,
  ArrowUpRight,
  ArrowDownLeft,
  Filter,
  RefreshCw,
  AlertCircle,
  Building,
  CheckCircle2,
  Clock,
  Send,
  Printer,
  Pencil,
  Trash2,
} from 'lucide-react';
import { partyService, historicalBillService, paymentService } from '../services/api';
import { formatCurrency, exportLedgerToPDF, exportLedgerToExcel, shareLedgerOnWhatsApp } from '../utils/exportUtils';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import HistoricalBillPrintModal from '../components/HistoricalBillPrintModal';
import EditPaymentModal from '../components/EditPaymentModal';
import EditHistoricalBillModal from '../components/EditHistoricalBillModal';
import PaginationBar from '../components/PaginationBar';

const PartyLedger = ({ parties = [], selectedPartyId: initialPartyId = '', onOpenPaymentModal, refreshTrigger }) => {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const [selectedPartyId, setSelectedPartyId] = useState(initialPartyId || '');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [ledgerData, setLedgerData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Edit Modals State
  const [selectedPaymentForEdit, setSelectedPaymentForEdit] = useState(null);
  const [isEditPaymentModalOpen, setIsEditPaymentModalOpen] = useState(false);

  const [selectedBillForEdit, setSelectedBillForEdit] = useState(null);
  const [isEditBillModalOpen, setIsEditBillModalOpen] = useState(false);

  const handleEditPayment = (row) => {
    setSelectedPaymentForEdit({
      ...row,
      id: row.refNo || row.id || row._id,
      receiptNumber: row.refNo || row.id,
      amountPaid: row.credit,
      date: row.date,
      paymentMode: row.paymentMode,
      notes: row.notes,
      party: ledgerData?.party,
    });
    setIsEditPaymentModalOpen(true);
  };

  const handleEditBill = (row) => {
    setSelectedBillForEdit({
      ...row,
      id: row.refNo || row.id || row._id,
      billNumber: row.refNo || row.id,
      subTotal: row.debit,
      paymentReceived: row.paidAmount || 0,
      balanceDue: row.remainingBalance,
      date: row.date,
      party: ledgerData?.party,
      notes: row.notes,
    });
    setIsEditBillModalOpen(true);
  };

  const handleDeleteRow = async (row) => {
    const isPayment = row.type === 'PAYMENT' || row.credit > 0 || row.refNo?.startsWith('RCP-') || row.refNo?.startsWith('TX-');
    const ref = row.refNo || row.id || row._id;
    const desc = isPayment ? `Payment Receipt #${ref}` : `Bill / Invoice #${ref}`;
    const amt = row.credit > 0 ? row.credit : row.debit;

    const confirmMsg = `${desc}\nAmount: ${formatCurrency(amt || 0)}\n\n${t('deleteRowConfirmPrompt') || 'Are you sure you want to delete this record?\n\nThis will immediately reverse and recalculate the party balance in the ledger.'}`;
    if (!window.confirm(confirmMsg)) {
      return;
    }

    try {
      setLoading(true);
      if (isPayment) {
        await paymentService.delete(ref);
      } else {
        await historicalBillService.delete(ref);
      }
      await fetchLedger();
    } catch (err) {
      console.error('Delete error:', err);
      alert(err.response?.data?.message || err.message || 'Failed to delete record');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenInvoice = async (row) => {
    try {
      const res = await historicalBillService.getPrintData(row.refNo);
      if (res.data?.success && res.data.data) {
        setSelectedInvoice({
          ...res.data.data,
          date: res.data.data.date || row.date,
        });
        setIsPrintModalOpen(true);
        return;
      }
    } catch (e) {
      // Fallback: construct printable invoice from ledger row
      const fallback = {
        billNumber: row.refNo,
        date: row.date,
        party: ledgerData?.party,
        items: [
          {
            srNo: 1,
            description: row.notes || 'Goods Dispatch & Supplies',
            bags: 0,
            qtyPerBag: 0,
            totalWeight: 1,
            rate: row.debit,
            amount: row.debit,
          },
        ],
        subTotal: row.debit,
        paymentReceived: row.credit || 0,
        balanceDue: row.remainingBalance,
        paymentStatus: row.paymentStatus || (row.remainingBalance <= 0 ? 'PAID' : 'UNPAID'),
        notes: row.notes,
      };
      setSelectedInvoice(fallback);
      setIsPrintModalOpen(true);
    }
  };

  useEffect(() => {
    if (initialPartyId) {
      setSelectedPartyId(initialPartyId);
    } else if (parties.length > 0) {
      const exists = parties.some((p) => (p._id || p.id) === selectedPartyId);
      if (!exists) {
        setSelectedPartyId(parties[0]._id || parties[0].id);
      }
    }
  }, [parties, initialPartyId]);

  useEffect(() => {
    if (selectedPartyId) {
      fetchLedger();
    }
  }, [selectedPartyId, startDate, endDate, refreshTrigger]);

  const fetchLedger = async () => {
    if (!selectedPartyId) return;
    try {
      setLoading(true);
      setError('');
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const res = await partyService.getLedger(selectedPartyId, params);
      if (res.data?.success) {
        setLedgerData(res.data.data);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to load ledger');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDateFilter = (days) => {
    if (days === 0) {
      setStartDate('');
      setEndDate('');
      return;
    }
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - days);
    setStartDate(start.toISOString().split('T')[0]);
    setEndDate(end.toISOString().split('T')[0]);
  };

  const filteredEvents = (ledgerData?.ledger || []).filter((item) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.refNo.toLowerCase().includes(q) ||
      (item.notes && item.notes.toLowerCase().includes(q)) ||
      item.type.toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedPartyId, startDate, endDate, searchQuery]);

  return (
    <div className="space-y-6 font-sans">
      {/* Top Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-lg space-y-4 transition-colors">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          {/* Party Selector */}
          <div className="flex-1 min-w-0 sm:min-w-[260px]">
            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wider">
              Select B2B Party / Customer
            </label>
            <div className="relative">
              <Building className="w-4 h-4 text-indigo-500 absolute left-3.5 top-3" />
              <select
                value={selectedPartyId}
                onChange={(e) => setSelectedPartyId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold rounded-2xl pl-10 pr-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition shadow-sm"
              >
                {parties.length === 0 ? (
                  <option value="">-- No Parties Available --</option>
                ) : (
                  parties.map((p) => {
                    const pId = p._id || p.id;
                    return (
                      <option key={pId} value={pId}>
                        {p.name} ({p.type}) - Due: {formatCurrency(p.currentBalance)}
                      </option>
                    );
                  })
                )}
              </select>
            </div>
          </div>

          {/* Date Range Inputs */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[130px] sm:flex-none">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">From Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full sm:w-auto bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <span className="text-slate-400 pb-2 hidden sm:inline">-</span>
            <div className="flex-1 min-w-[130px] sm:flex-none">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">To Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full sm:w-auto bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Quick Date Pills */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => handleQuickDateFilter(0)}
              className="h-[34px] inline-flex items-center justify-center whitespace-nowrap text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 rounded-xl font-bold border border-slate-200 dark:border-slate-700 transition cursor-pointer"
            >
              {t('filterAll')}
            </button>
            <button
              type="button"
              onClick={() => handleQuickDateFilter(30)}
              className="h-[34px] inline-flex items-center justify-center whitespace-nowrap text-xs bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 px-3.5 rounded-xl font-bold border border-indigo-200 dark:border-indigo-800/50 transition cursor-pointer"
            >
              {t('filter30Days')}
            </button>
          </div>
        </div>

        {/* Action Controls & Export */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search Invoice #, Receipt #, Notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center space-x-2 w-full sm:w-auto justify-end flex-wrap gap-y-2">
            <button
              onClick={() => ledgerData && shareLedgerOnWhatsApp(ledgerData, user?.companyName, user?.upiId)}
              disabled={!ledgerData}
              className="inline-flex items-center space-x-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-bold px-3 py-2 rounded-xl border border-emerald-500/30 transition disabled:opacity-50"
              title="Share Passbook Summary on WhatsApp"
            >
              <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>WhatsApp</span>
            </button>

            <button
              onClick={() => ledgerData && exportLedgerToPDF(ledgerData, startDate, endDate, user?.companyName)}
              disabled={!ledgerData}
              className="inline-flex items-center space-x-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-bold px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/50 transition disabled:opacity-50"
            >
              <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              <span>{t('exportPdf')}</span>
            </button>

            <button
              onClick={() => ledgerData && exportLedgerToExcel(ledgerData, user?.companyName)}
              disabled={!ledgerData}
              className="inline-flex items-center space-x-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800/50 transition disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{t('exportExcel')}</span>
            </button>

            <button
              onClick={() => onOpenPaymentModal(selectedPartyId)}
              className="inline-flex items-center space-x-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black px-4 py-2 rounded-xl shadow-lg shadow-emerald-600/25 transition transform active:scale-95"
            >
              <CreditCard className="w-4 h-4" />
              <span>{t('receivePayment')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Loading & Error States */}
      {loading && (
        <div className="py-12 flex items-center justify-center space-x-2 text-indigo-500 dark:text-indigo-400 text-sm">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span className="font-semibold">Calculating Dynamic Ledger Passbook...</span>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm rounded-2xl p-4 flex items-center space-x-3">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-500" />
          <span>{error}</span>
        </div>
      )}

      {!loading && ledgerData && (
        <>
          {/* 3 Prominent Balance Metrics (Step 3.2 Requirement) */}
          {(() => {
            const openBal = Number(ledgerData.openingBalance) || 0;
            const isPayableOpen =
              ledgerData.party?.openingBalanceType === 'TO_PAY' ||
              ledgerData.party?.openingBalanceType === 'PAYABLE';
            const fullPayable = Math.round(((ledgerData.totalDebit || 0) + (isPayableOpen ? 0 : openBal) + Number.EPSILON) * 100) / 100;
            const totalRec = Math.round(((ledgerData.totalCredit || 0) + (isPayableOpen ? openBal : 0) + Number.EPSILON) * 100) / 100;
            const remBal = Math.round(((ledgerData.closingBalance !== undefined ? ledgerData.closingBalance : fullPayable - totalRec) + Number.EPSILON) * 100) / 100;
            const status = remBal <= 0 ? 'PAID' : totalRec > 0 ? 'PARTIAL' : 'UNPAID';

            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* 1. [Full Payable] in white/neutral */}
                <div className="bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 p-5 rounded-3xl shadow-sm relative overflow-hidden transition-all hover:border-slate-300 dark:hover:border-slate-700">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      {t('totalBilledInvoices')}
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
                      <ArrowUpRight className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
                    {formatCurrency(fullPayable)}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 font-medium">
                    {openBal > 0 ? `${t('openingBalance')}: ${formatCurrency(openBal)} + ` : ''}{t('dispatchInvoices')}
                  </p>
                </div>

                {/* 2. [Total Received] in emerald/green */}
                <div className="bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-white dark:to-slate-900 border-2 border-emerald-500/30 p-5 rounded-3xl shadow-sm relative overflow-hidden transition-all hover:border-emerald-500/50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                      {t('totalPaymentsRecorded')}
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                      <ArrowDownLeft className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 font-mono tracking-tight">
                    {formatCurrency(totalRec)}
                  </div>
                  <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-2 font-medium">
                    {t('totalPaymentsCredit')}
                  </p>
                </div>

                {/* 3. [Remaining Balance] in amber/yellow with due status badge */}
                <div className="bg-gradient-to-br from-amber-500/15 via-amber-500/5 to-white dark:to-slate-900 border-2 border-amber-500/40 p-5 rounded-3xl shadow-sm relative overflow-hidden transition-all hover:border-amber-500/60">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-black text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                      {t('remainingOutstanding')}
                    </span>

                    {/* Due status badge: UNPAID / PARTIAL / PAID */}
                    {status === 'PAID' && (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-500 text-white shadow-sm shadow-emerald-500/25">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{t('statusPaid')}</span>
                      </span>
                    )}
                    {status === 'PARTIAL' && (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-sky-500 text-white shadow-sm shadow-sky-500/25">
                        <Clock className="w-3 h-3" />
                        <span>{t('statusPartial')}</span>
                      </span>
                    )}
                    {status === 'UNPAID' && (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/25">
                        <AlertCircle className="w-3 h-3" />
                        <span>{t('statusUnpaid')}</span>
                      </span>
                    )}
                  </div>

                  <div className="text-2xl sm:text-3xl font-black text-amber-600 dark:text-amber-400 font-mono tracking-tight">
                    {formatCurrency(remBal)}
                  </div>
                  <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-2 font-medium">
                    {t('pendingDueExplanation')}
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Date-wise Passbook Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl overflow-hidden transition-colors">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/80">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {ledgerData.party?.name} - {t('passbookStatement')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('chronologicalHistory')}
                </p>
              </div>
              <span className="text-xs font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 px-3 py-1 rounded-full border border-indigo-500/30">
                {filteredEvents.length} {t('recordsFound')}
              </span>
            </div>

            {/* Mobile Card View (< 768px) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredEvents.length === 0 ? (
                <div className="text-center py-10 text-xs text-slate-400">
                  {t('noTransactionsFound')}
                </div>
              ) : (
                filteredEvents
                  .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                  .map((row, idx) => {
                    const isOpening = row.type === 'OPENING_BALANCE';
                    const isDispatch = row.type === 'DISPATCH';
                    const isPayment = !isOpening && (row.type === 'PAYMENT' || row.credit > 0 || row.refNo?.startsWith('RCP-') || row.refNo?.startsWith('TX-'));
                    const isHistoricalOrInvoice = isDispatch || row.debit > 0 || row.refNo?.startsWith('HB-') || row.refNo?.startsWith('BILL-') || row.refNo?.startsWith('HIST-');

                    return (
                      <div key={idx} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono font-black text-slate-900 dark:text-white block truncate">
                              {row.refNo}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {new Date(row.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border shrink-0 ${
                              isOpening
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700/60'
                                : isDispatch
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700/60'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/60'
                            }`}
                          >
                            {isOpening ? 'OPENING' : isDispatch ? 'DISPATCH' : 'PAYMENT'}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/60 rounded-2xl p-2.5 text-center">
                          <div>
                            <span className="text-[10px] text-amber-500 block">Debit</span>
                            <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                              {row.debit > 0 ? formatCurrency(row.debit) : '-'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-emerald-500 block">Credit</span>
                            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {row.credit > 0 ? formatCurrency(row.credit) : '-'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block">Balance</span>
                            <span className="font-mono font-black text-slate-900 dark:text-white">
                              {formatCurrency(row.remainingBalance)}
                            </span>
                          </div>
                        </div>

                        {row.notes && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{row.notes}</p>
                        )}

                        {(isHistoricalOrInvoice || isPayment) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {isHistoricalOrInvoice && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenInvoice(row)}
                                  className="min-h-[38px] px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>{t('viewInvoice')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleEditBill(row)}
                                  className="min-h-[38px] px-3 rounded-xl bg-amber-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>{t('edit')}</span>
                                </button>
                              </>
                            )}
                            {isPayment && (
                              <button
                                type="button"
                                onClick={() => handleEditPayment(row)}
                                className="min-h-[38px] px-3 rounded-xl bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{t('edit')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(row)}
                              className="min-h-[38px] px-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto custom-scrollbar">
              <table className="w-full min-w-[650px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-800">
                    <th className="py-3.5 px-4">{t('paymentValueDate')}</th>
                    <th className="py-3.5 px-4">{t('transactionType')}</th>
                    <th className="py-3.5 px-4">{t('refInvoiceNo')}</th>
                    <th className="py-3.5 px-4 text-right">{t('debitRs')}</th>
                    <th className="py-3.5 px-4 text-right">{t('creditRs')}</th>
                    <th className="py-3.5 px-4 text-right">{t('remainingBalanceRs')}</th>
                    <th className="py-3.5 px-4">{t('status')}</th>
                    <th className="py-3.5 px-4">{t('modeNotes')}</th>
                    <th className="py-3.5 px-4 text-center md:sticky md:right-0 bg-slate-100 dark:bg-slate-800 font-black z-10 border-l border-slate-200 dark:border-slate-700 shadow-sm">
                      {t('actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                  {filteredEvents.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="text-center py-12 text-slate-400">
                        {t('noTransactionsFound')}
                      </td>
                    </tr>
                  ) : (
                    filteredEvents
                      .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                      .map((row, idx) => {
                      const isOpening = row.type === 'OPENING_BALANCE';
                      const isDispatch = row.type === 'DISPATCH';
                      const isPayment = !isOpening && (row.type === 'PAYMENT' || row.credit > 0 || row.refNo?.startsWith('RCP-') || row.refNo?.startsWith('TX-'));
                      const isHistoricalOrInvoice = isDispatch || row.debit > 0 || row.refNo?.startsWith('HB-') || row.refNo?.startsWith('BILL-') || row.refNo?.startsWith('HIST-');

                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                          <td className="py-3.5 px-4 font-mono font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {new Date(row.date).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>

                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center space-x-1 font-bold text-[11px] px-2.5 py-0.5 rounded-full border ${
                                isOpening
                                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700/60'
                                  : isDispatch
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700/60'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/60'
                              }`}
                            >
                              <span>{isOpening ? 'OPENING BALANCE' : isDispatch ? 'DISPATCH' : 'PAYMENT'}</span>
                            </span>
                          </td>

                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">
                            <div className="flex items-center space-x-2">
                              <span>{row.refNo}</span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                            {row.debit > 0 ? formatCurrency(row.debit) : '-'}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            {row.credit > 0 ? formatCurrency(row.credit) : '-'}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono font-black text-slate-900 dark:text-white bg-slate-50/50 dark:bg-slate-950/50 whitespace-nowrap">
                            {formatCurrency(row.remainingBalance)}
                          </td>

                          <td className="py-3.5 px-4">
                            {isOpening ? (
                              <span className="text-[10px] font-black bg-sky-500/15 text-sky-700 dark:text-sky-300 px-2.5 py-1 rounded-full border border-sky-500/30 flex items-center gap-1 w-max">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>OPENING RECORD</span>
                              </span>
                            ) : isDispatch ? (
                              <span
                                className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider border ${
                                  row.paymentStatus === 'PAID'
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                    : row.paymentStatus === 'PARTIAL'
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                }`}
                              >
                                {row.paymentStatus}
                              </span>
                            ) : (
                              <span className="text-[10px] font-black bg-teal-500/15 text-teal-600 dark:text-teal-300 px-2.5 py-1 rounded-full border border-teal-500/30 flex items-center gap-1 w-max">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>RECONCILED</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                            {row.notes}
                          </td>

                          {/* Actions Column (Sticky on right for instant accessibility) */}
                          <td className="py-3.5 px-4 text-center whitespace-nowrap sticky right-0 bg-white dark:bg-slate-900 z-10 border-l border-slate-100 dark:border-slate-800 shadow-sm">
                            <div className="flex items-center justify-center space-x-1.5">
                              {isHistoricalOrInvoice && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenInvoice(row)}
                                    className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 text-indigo-600 dark:text-indigo-400 transition"
                                    title={t('viewInvoice')}
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleEditBill(row)}
                                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-[11px] transition shadow-sm"
                                    title={t('edit')}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>{t('edit')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRow(row)}
                                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 transition border border-rose-200 dark:border-rose-900/50"
                                    title={t('delete')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}

                              {isPayment && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleEditPayment(row)}
                                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition shadow-sm"
                                    title={t('edit')}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>{t('edit')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRow(row)}
                                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 transition border border-rose-200 dark:border-rose-900/50"
                                    title={t('delete')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              totalItems={filteredEvents.length}
              currentPage={currentPage}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(sz) => {
                setPageSize(sz);
                setCurrentPage(1);
              }}
            />
          </div>
        </>
      )}

      {/* Historical Bill / Dispatch Printable Tax Invoice Modal */}
      <HistoricalBillPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => {
          setIsPrintModalOpen(false);
          setSelectedInvoice(null);
        }}
        billData={selectedInvoice}
      />

      {/* Edit Received Payment Modal */}
      <EditPaymentModal
        isOpen={isEditPaymentModalOpen}
        onClose={() => {
          setIsEditPaymentModalOpen(false);
          setSelectedPaymentForEdit(null);
        }}
        paymentData={selectedPaymentForEdit}
        partyName={ledgerData?.party?.name}
        onSuccess={() => {
          fetchLedger();
        }}
      />

      {/* Edit Past Invoice / Historical Bill Modal */}
      <EditHistoricalBillModal
        isOpen={isEditBillModalOpen}
        onClose={() => {
          setIsEditBillModalOpen(false);
          setSelectedBillForEdit(null);
        }}
        billData={selectedBillForEdit}
        onSuccess={() => {
          fetchLedger();
        }}
      />
    </div>
  );
};

export default PartyLedger;
