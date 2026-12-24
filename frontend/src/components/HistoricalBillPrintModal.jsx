import React, { useRef } from 'react';
import {
  X,
  Printer,
  Download,
  FileText,
  FileSpreadsheet,
} from 'lucide-react';
import { formatCurrency, exportHistoricalBillToPDF, exportHistoricalBillToExcel, printElementById } from '../utils/exportUtils';
import { useAuth } from '../context/AuthContext';

const HistoricalBillPrintModal = ({ isOpen, onClose, billData }) => {
  const { user } = useAuth();
  const printRef = useRef(null);

  if (!isOpen || !billData) return null;

  const currentCompanyName = user?.companyName || 'Sahajo Enterprise';
  const companyAddress = user?.address || 'Industrial Area, Factory Units & Heavy Manufacturing Division';
  const companyGstin = user?.gstin || 'N/A';
  const currentUpiId = user?.upiId || 'enterprise@upi';

  const party = billData.party || billData.partyId || {};
  const items = billData.items || [];
  const billNumber = billData.billNumber || billData.orderNumber || 'HIST-BILL';
  const billDate = billData.date ? new Date(billData.date) : new Date();
  const formattedDate = billDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const createdDateStr = billData.createdAt
    ? new Date(billData.createdAt).toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : formattedDate;

  const totalBags = items.reduce((sum, it) => sum + (Number(it.bags) || 0), 0);
  const totalWeight =
    Math.round((items.reduce((sum, it) => sum + (Number(it.totalWeight) || 0), 0) + Number.EPSILON) * 100) / 100;
  const subTotal = Number(billData.subTotal || billData.totalAmount || 0);
  const paymentReceived = Number(billData.paymentReceived || billData.paidAmount || 0);
  const balanceDue = Number(billData.balanceDue !== undefined ? billData.balanceDue : subTotal - paymentReceived);
  const paymentStatus = billData.paymentStatus || (balanceDue <= 0 ? 'PAID' : paymentReceived > 0 ? 'PARTIAL' : 'UNPAID');
  const partyPhone = party.phone ? `+91 ${party.phone.replace(/\D/g, '').slice(-10)}` : 'N/A';

  const handlePrint = () => {
    printElementById('printable-historical-bill', `Bill_${billNumber}`);
  };

  const handleDownloadPDF = () => {
    exportHistoricalBillToPDF(billData, currentCompanyName);
  };

  const handleDownloadExcel = () => {
    exportHistoricalBillToExcel(billData, currentCompanyName);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fadeIn print:static print:p-0 print:bg-white print:backdrop-blur-none">
      {/* Container */}
      <div className="bg-white border border-slate-300 w-full max-w-5xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-900 print:max-h-none print:overflow-visible print:w-full print:max-w-none print:border-none print:shadow-none print:rounded-none">
        {/* Top Modal Header (Hidden during print) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white print:hidden">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white">
                Invoice Preview: <span className="font-mono text-amber-300">#{billNumber}</span>
              </h3>
              <p className="text-[11px] text-slate-300">
                Detailed Manufacturing Tax Invoice / Register Statement
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            title="Close Preview"
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Invoice Document Body */}
        <div
          id="printable-historical-bill"
          ref={printRef}
          className="p-4 sm:p-6 overflow-y-auto space-y-3 bg-white text-slate-900 print:p-0 print:overflow-visible print:space-y-2.5"
        >
          {/* 1. Header Banner: Slate-Blue + Amber Accent */}
          <div className="flex items-stretch rounded-t-lg overflow-hidden border border-slate-300">
            <div className="flex-1 bg-[#486880] text-white px-4 py-2.5 flex items-center justify-between">
              <div>
                <h1 className="text-sm sm:text-base font-black tracking-wide uppercase">
                  TAX INVOICE - MANUFACTURING DIVISION
                </h1>
                <p className="text-[10px] text-slate-200 font-medium">
                  {currentCompanyName} • Invoice #{billNumber}
                </p>
              </div>
              <div className="text-right text-[11px] font-mono">
                <div className="font-bold">Date: {formattedDate}</div>
                <div className="text-[10px] uppercase font-extrabold text-amber-300">
                  Status: {paymentStatus}
                </div>
              </div>
            </div>
            <div className="w-12 sm:w-20 bg-[#ebb052] shrink-0" />
          </div>

          {/* 2. 4-Column Party & Dispatch Details Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 border border-slate-300 divide-y sm:divide-y-0 sm:divide-x print:divide-y-0 print:divide-x divide-slate-300 text-[11px] bg-white">
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Plant Unit / Invoice Ref:</p>
              <p className="font-semibold text-slate-800">{currentCompanyName}</p>
              <p className="text-slate-600 font-mono">Inv No: #{billNumber}</p>
              <p className="text-slate-600 font-mono">Bill Date: {formattedDate}</p>
              <p className="text-slate-500 font-mono text-[10px]">Created: {createdDateStr}</p>
            </div>
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Dispatch From:</p>
              <p className="font-semibold text-slate-800">{currentCompanyName}</p>
              <p className="text-indigo-700 font-bold">Branch: {billData.dispatchBranch || 'Main Plant'}</p>
              <p className="text-slate-600 leading-snug">{companyAddress}</p>
              <p className="text-slate-600 font-mono">GSTIN: {companyGstin}</p>
            </div>
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Consignee (Ship To):</p>
              <p className="font-semibold text-slate-800">{party.name || 'Valued Customer'}</p>
              <p className="text-slate-600 leading-snug">{party.address || 'N/A'}</p>
              <p className="text-slate-600 font-mono">GSTIN: {party.gstin || 'N/A'}</p>
            </div>
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Buyer (Bill To):</p>
              <p className="font-semibold text-slate-800">{party.name || 'Valued Customer'}</p>
              <p className="text-slate-600 font-mono">Phone: {partyPhone}</p>
              <p className="text-slate-600 font-mono">GSTIN: {party.gstin || 'N/A'}</p>
            </div>
          </div>

          {/* 3. Amber Logistics Strip */}
          <div className="border border-slate-300 overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-5 print:grid-cols-5 bg-[#ebb052] text-slate-900 font-extrabold text-[10px] sm:text-[11px] divide-x divide-amber-600/30">
              <div className="px-2.5 py-1.5">Transporter Name</div>
              <div className="px-2.5 py-1.5">LR No</div>
              <div className="px-2.5 py-1.5">Lorry / Vehicle No</div>
              <div className="px-2.5 py-1.5">LR Date</div>
              <div className="px-2.5 py-1.5 col-span-2 sm:col-span-1">Delivery Note</div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 print:grid-cols-5 bg-white text-slate-800 text-[10px] sm:text-[11px] font-mono divide-x divide-slate-200 border-t border-slate-300">
              <div className="px-2.5 py-1.5 truncate">{billData.transporterName || 'Self / Direct'}</div>
              <div className="px-2.5 py-1.5 truncate">{billData.lrNumber || billNumber}</div>
              <div className="px-2.5 py-1.5 truncate">{billData.vehicleNumber || billData.lorryNumber || 'As Dispatched'}</div>
              <div className="px-2.5 py-1.5 truncate">{formattedDate}</div>
              <div className="px-2.5 py-1.5 truncate font-sans col-span-2 sm:col-span-1">{billData.notes || 'Standard Dispatch'}</div>
            </div>
          </div>

          {/* 4. Detailed Itemized Table */}
          <div className="overflow-x-auto border border-slate-300">
            <table className="w-full border-collapse text-[10px] sm:text-[11px]">
              <thead>
                <tr className="bg-[#486880] text-white font-bold">
                  <th className="py-1.5 px-2 border border-slate-400/50 text-center w-9">S.No</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-center">Date</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-left">Item Code</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-left">Product Description</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-center">Bags / Batch</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-right">Net Wt (kg)</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-right">Qty / Bag</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-center">Unit</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-right">Rate (₹/kg)</th>
                  <th className="py-1.5 px-2 border border-slate-400/50 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-6 text-center text-slate-400">
                      No line items recorded.
                    </td>
                  </tr>
                ) : (
                  items.map((it, idx) => {
                    const itemCode = it.sku || it.itemCode || `ITM-${String(idx + 1).padStart(4, '0')}`;
                    const rawRowDate = it.date || it.billDate || it.entryDate;
                    const rowDate = rawRowDate
                      ? new Date(rawRowDate).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })
                      : formattedDate;
                    return (
                      <tr key={it._id || idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        <td className="py-1.5 px-2 border border-slate-300 text-center font-mono">{idx + 1}</td>
                        <td className="py-1.5 px-2 border border-slate-300 text-center font-mono text-slate-700 whitespace-nowrap">
                          {rowDate}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 font-mono text-slate-700">{itemCode}</td>
                        <td className="py-1.5 px-2 border border-slate-300 font-bold text-slate-900">
                          {it.description || 'Goods Item'}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 text-center font-mono">
                          {it.bags > 0 ? `${it.bags} Bags` : it.batchNo || '-'}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 text-right font-mono font-bold">
                          {Number(it.totalWeight || 0).toFixed(2)}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                          {it.qtyPerBag > 0 ? `${Number(it.qtyPerBag).toFixed(2)} kg` : '-'}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 text-center uppercase">
                          {it.unit || 'KG'}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                          {formatCurrency(it.rate)}
                        </td>
                        <td className="py-1.5 px-2 border border-slate-300 text-right font-mono font-black">
                          {formatCurrency(it.amount)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-extrabold text-slate-900">
                  <td colSpan={4} className="py-1.5 px-2 border border-slate-300 text-right uppercase">Total</td>
                  <td className="py-1.5 px-2 border border-slate-300 text-center font-mono">
                    {totalBags > 0 ? `${totalBags} Bags` : '-'}
                  </td>
                  <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">{totalWeight.toFixed(2)}</td>
                  <td colSpan={3} className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                    Subtotal / Bill Total:
                  </td>
                  <td className="py-1.5 px-2 border border-slate-300 text-right font-mono font-black">
                    {formatCurrency(subTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* 5. Bottom 4-Column Detailed Footer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 border border-slate-300 divide-y lg:divide-y-0 lg:divide-x print:divide-y-0 print:divide-x divide-slate-300 text-[10px] sm:text-[11px] bg-slate-50/70 break-inside-avoid">
            {/* Packaging / Logistics Notes */}
            <div className="p-2.5 space-y-1">
              <p className="font-extrabold text-slate-900">Packaging / Logistics Notes:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-slate-600 leading-snug">
                <li>{billData.notes || 'Goods dispatched in good condition as per register.'}</li>
                <li>Weight verified &amp; calculated based on bag/loose units.</li>
              </ul>
            </div>

            {/* Payment & Balance Summary */}
            <div className="p-2.5 space-y-1 font-mono">
              <p className="font-sans font-extrabold text-slate-900">Payment Summary:</p>
              <div className="flex justify-between text-slate-600">
                <span>Bill Total:</span>
                <span className="font-bold text-slate-900">{formatCurrency(subTotal)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Paid / Adv:</span>
                <span className="font-bold">{formatCurrency(paymentReceived)}</span>
              </div>
              <div className="flex justify-between text-amber-700 font-black border-t border-slate-300 pt-1">
                <span>Balance Due:</span>
                <span>{formatCurrency(balanceDue)}</span>
              </div>
            </div>

            {/* Bank / UPI Details */}
            <div className="p-2.5 space-y-1">
              <p className="font-extrabold text-slate-900">Bank / UPI Details:</p>
              <p className="font-semibold text-slate-800">{currentCompanyName}</p>
              <p className="font-mono text-slate-600">UPI: {currentUpiId}</p>
              <p className="font-mono text-slate-600">GSTIN: {companyGstin}</p>
            </div>

            {/* Signatures */}
            <div className="p-2.5 flex flex-col justify-between text-center">
              <p className="font-extrabold text-slate-900">Signatures:</p>
              <div className="mt-8 border-t border-slate-400 pt-1 text-[10px] text-slate-600 font-semibold">
                Authorized Signatory
              </div>
            </div>
          </div>

          <div className="h-1.5 bg-gradient-to-r from-[#486880] via-[#486880] to-[#ebb052] rounded-b" />
        </div>

        {/* Modal Footer Controls */}
        <div className="px-5 py-3 border-t border-slate-200 flex justify-end items-center space-x-2.5 bg-slate-50 print:hidden">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
          >
            Close
          </button>

          <button
            onClick={handleDownloadPDF}
            className="inline-flex items-center space-x-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 font-bold text-xs px-4 py-2 rounded-xl transition cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download PDF</span>
          </button>

          <button
            onClick={handleDownloadExcel}
            className="inline-flex items-center space-x-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 font-bold text-xs px-4 py-2 rounded-xl transition cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Download Excel</span>
          </button>

          <button
            onClick={handlePrint}
            className="inline-flex items-center space-x-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-black text-xs px-5 py-2 rounded-xl shadow-md transition cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Invoice</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default HistoricalBillPrintModal;
