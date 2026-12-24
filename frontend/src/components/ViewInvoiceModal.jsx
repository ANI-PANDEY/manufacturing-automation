import React, { useState } from 'react';
import { X, Printer, Download, FileText, FileSpreadsheet, Trash2, Send, Copy, Check } from 'lucide-react';
import { formatCurrency, exportInvoiceToPDF, exportInvoiceToExcel, printElementById, shareInvoiceOnWhatsApp, getUPIQRCodeImageURL } from '../utils/exportUtils';
import { useAuth } from '../context/AuthContext';
import { useIndustry } from '../context/IndustryContext';

const ViewInvoiceModal = ({ isOpen, onClose, order = null, onDeleteOrder = null }) => {
  const { user } = useAuth();
  const { activePreset } = useIndustry();
  const [copiedUpi, setCopiedUpi] = useState(false);

  if (!isOpen || !order) return null;

  const currentCompanyName = user?.companyName || 'Sahajo Enterprise';
  const currentUpiId = user?.upiId || 'enterprise@upi';
  const companyAddress = user?.address || 'Industrial Area, Manufacturing Division';
  const companyGstin = user?.gstin || 'N/A';

  const items = order.items || [];
  const taxRate = Number(order.taxRate ?? 18);
  const halfTaxRate = Math.round((taxRate / 2) * 100) / 100;

  const totalBags = items.reduce((s, it) => s + (Number(it.bags) || 0), 0);
  const totalQty = Math.round((items.reduce((s, it) => s + (Number(it.quantity) || 0), 0) + Number.EPSILON) * 100) / 100;
  const computedSubtotal = items.reduce(
    (s, it) => s + (Number(it.subtotal) || (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
    0
  );
  const subtotalAmount = Number(order.subtotalAmount ?? computedSubtotal);
  const taxAmount = Number(order.taxAmount ?? Math.round(subtotalAmount * (taxRate / 100) * 100) / 100);
  const cgstTotal = Math.round((taxAmount / 2) * 100) / 100;
  const sgstTotal = Math.round((taxAmount - cgstTotal) * 100) / 100;
  const totalAmount = Number(order.totalAmount ?? subtotalAmount + taxAmount);
  const paidAmount = Number(order.paidAmount || 0);
  const balanceDue = Number(order.balanceDue ?? Math.max(0, totalAmount - paidAmount));

  const invoiceDate = order.orderDate
    ? new Date(order.orderDate).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : '-';
  const createdDateStr = order.createdAt
    ? new Date(order.createdAt).toLocaleString('en-IN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : invoiceDate;

  const handlePrint = () => {
    printElementById('printable-invoice', `Invoice_${order.orderNumber || 'Bill'}`);
  };

  const handleDownloadPDF = () => {
    exportInvoiceToPDF(order, currentCompanyName, currentUpiId);
  };

  const handleDownloadExcel = () => {
    exportInvoiceToExcel(order, currentCompanyName, currentUpiId);
  };

  const handleWhatsAppShare = () => {
    shareInvoiceOnWhatsApp(order, currentCompanyName, currentUpiId);
  };

  const handleCopyUPI = () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(currentUpiId);
      }
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch (err) {
      console.warn('UPI Copy fallback:', err);
    }
  };

  const qrImageUrl = getUPIQRCodeImageURL(currentUpiId, currentCompanyName, balanceDue, 140);
  const partyPhone = order.party?.phone ? `+91 ${order.party.phone.replace(/\D/g, '').slice(-10)}` : 'N/A';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn font-sans print:static print:p-0 print:bg-white print:backdrop-blur-none">
      <div className="bg-white border border-slate-300 w-full max-w-5xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-900 print:max-h-none print:overflow-visible print:w-full print:max-w-none print:border-none print:shadow-none print:rounded-none">

        {/* Top Modal Action Bar (Hidden on Print) */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-300">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                <span>Tax Invoice Preview</span>
                <span className="text-[10px] bg-sky-500/20 text-sky-300 font-mono px-2 py-0.5 rounded-full border border-sky-500/30">
                  {order.orderNumber}
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">Detailed Manufacturing Tax Invoice</p>
            </div>
          </div>

          <div className="flex items-center space-x-2 flex-wrap">
            <button
              onClick={handleWhatsAppShare}
              className="inline-flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>
            {onDeleteOrder && (
              <button
                onClick={() => onDeleteOrder(order)}
                className="inline-flex items-center space-x-1 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold px-2.5 py-1.5 rounded-xl border border-rose-500/30 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            )}
            <button
              onClick={handleDownloadPDF}
              className="inline-flex items-center space-x-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
            <button
              onClick={handleDownloadExcel}
              className="inline-flex items-center space-x-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              onClick={handlePrint}
              className="inline-flex items-center space-x-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold px-3 py-1.5 rounded-xl transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Detailed Printable Tax Invoice Document */}
        <div id="printable-invoice" className="p-4 sm:p-6 overflow-y-auto bg-white text-slate-900 space-y-3 print:p-0 print:overflow-visible print:space-y-2.5">

          {/* 1. Header Banner: Slate-Blue + Amber Accent */}
          <div className="flex items-stretch rounded-t-lg overflow-hidden border border-slate-300">
            <div className="flex-1 bg-[#486880] text-white px-4 py-2.5 flex items-center justify-between">
              <div>
                <h2 className="text-sm sm:text-base font-black tracking-wide uppercase">
                  TAX INVOICE - {activePreset?.name?.toUpperCase() || 'MANUFACTURING DIVISION'}
                </h2>
                <p className="text-[10px] text-slate-200 font-medium">
                  {currentCompanyName} • Invoice #{order.orderNumber}
                </p>
              </div>
              <div className="text-right text-[11px] font-mono">
                <div className="font-bold">Date: {invoiceDate}</div>
                <div className="text-[10px] uppercase font-extrabold text-amber-300">
                  Status: {order.paymentStatus || 'UNPAID'}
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
              <p className="text-slate-600 font-mono">Inv No: {order.orderNumber}</p>
              <p className="text-slate-600 font-mono">Bill Date: {invoiceDate}</p>
              <p className="text-slate-500 font-mono text-[10px]">Created: {createdDateStr}</p>
            </div>
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Dispatch From:</p>
              <p className="font-semibold text-slate-800">{currentCompanyName}</p>
              <p className="text-indigo-700 font-bold">Branch: {order.dispatchBranch || 'Main Plant'}</p>
              <p className="text-slate-600 leading-snug">{companyAddress}</p>
              <p className="text-slate-600 font-mono">GSTIN: {companyGstin}</p>
            </div>
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Consignee (Ship To):</p>
              <p className="font-semibold text-slate-800">{order.party?.name || 'N/A'}</p>
              <p className="text-slate-600 leading-snug">{order.party?.address || 'N/A'}</p>
              <p className="text-slate-600 font-mono">GSTIN: {order.party?.gstin || 'N/A'}</p>
            </div>
            <div className="p-2.5 space-y-0.5">
              <p className="font-extrabold text-slate-900">Buyer (Bill To):</p>
              <p className="font-semibold text-slate-800">{order.party?.name || 'N/A'}</p>
              <p className="text-slate-600 font-mono">Phone: {partyPhone}</p>
              <p className="text-slate-600 font-mono">GSTIN: {order.party?.gstin || 'N/A'}</p>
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
              <div className="px-2.5 py-1.5 truncate">{order.transporterName || 'Self / Direct'}</div>
              <div className="px-2.5 py-1.5 truncate">{order.lrNumber || order.orderNumber || '-'}</div>
              <div className="px-2.5 py-1.5 truncate">{order.vehicleNumber || order.lorryNumber || 'As Dispatched'}</div>
              <div className="px-2.5 py-1.5 truncate">{invoiceDate}</div>
              <div className="px-2.5 py-1.5 truncate font-sans col-span-2 sm:col-span-1">{order.dispatchNotes || 'Standard Dispatch'}</div>
            </div>
          </div>

          {/* 4. Detailed Itemized Table */}
          <div className="overflow-x-auto border border-slate-300">
            <table className="w-full border-collapse text-[10px] sm:text-[11px]">
              <thead>
                <tr className="bg-[#486880] text-white font-bold">
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-center w-9">S.No</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-center">Date</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-left">Item Code</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-left">Product Description</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-center">Bags / Batch</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-right">Net Wt / Qty</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-right">Qty / Bag</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-center">Unit</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-right">Base Rate (₹)</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-right">Taxable Amt</th>
                  <th colSpan={2} className="py-1 px-2 border border-slate-400/50 text-center">GST ({taxRate}%)</th>
                  <th rowSpan={2} className="py-1.5 px-2 border border-slate-400/50 text-right">Total (₹)</th>
                </tr>
                <tr className="bg-[#486880] text-white font-bold">
                  <th className="py-1 px-1.5 border border-slate-400/50 text-right">CGST {halfTaxRate}%</th>
                  <th className="py-1 px-1.5 border border-slate-400/50 text-right">SGST {halfTaxRate}%</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const rowTaxable = Number(item.subtotal) || (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                  const rowCgst = Math.round(rowTaxable * (halfTaxRate / 100) * 100) / 100;
                  const rowSgst = Math.round(rowTaxable * (halfTaxRate / 100) * 100) / 100;
                  const rowTotal = Math.round((rowTaxable + rowCgst + rowSgst) * 100) / 100;
                  const itemCode = item.sku || item.itemCode || `ITM-${String(idx + 1).padStart(4, '0')}`;
                  const rawRowDate = item.date || item.billDate || item.entryDate;
                  const rowDate = rawRowDate
                    ? new Date(rawRowDate).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : invoiceDate;
                  return (
                    <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                      <td className="py-1.5 px-2 border border-slate-300 text-center font-mono">{idx + 1}</td>
                      <td className="py-1.5 px-2 border border-slate-300 text-center font-mono text-slate-700 whitespace-nowrap">
                        {rowDate}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 font-mono text-slate-700">{itemCode}</td>
                      <td className="py-1.5 px-2 border border-slate-300 font-bold text-slate-900">
                        {item.productName || item.product?.productName || 'Goods Item'}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-center font-mono">
                        {item.bags > 0 ? `${item.bags} Bags` : item.batchNo || '-'}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-right font-mono font-bold">
                        {Number(item.quantity || 0).toFixed(2)}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                        {item.qtyPerBag > 0 ? Number(item.qtyPerBag).toFixed(2) : '-'}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-center uppercase">
                        {item.unit || 'Kg'}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                        {formatCurrency(item.unitPrice)}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                        {formatCurrency(rowTaxable)}
                      </td>
                      <td className="py-1.5 px-1.5 border border-slate-300 text-right font-mono">
                        {formatCurrency(rowCgst)}
                      </td>
                      <td className="py-1.5 px-1.5 border border-slate-300 text-right font-mono">
                        {formatCurrency(rowSgst)}
                      </td>
                      <td className="py-1.5 px-2 border border-slate-300 text-right font-mono font-black">
                        {formatCurrency(rowTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-extrabold text-slate-900">
                  <td colSpan={4} className="py-1.5 px-2 border border-slate-300 text-right uppercase">Total</td>
                  <td className="py-1.5 px-2 border border-slate-300 text-center font-mono">
                    {totalBags > 0 ? `${totalBags} Bags` : '-'}
                  </td>
                  <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">{totalQty.toFixed(2)}</td>
                  <td colSpan={3} className="py-1.5 px-2 border border-slate-300 text-right font-mono">
                    Taxable / Subtotal:
                  </td>
                  <td className="py-1.5 px-2 border border-slate-300 text-right font-mono">{formatCurrency(subtotalAmount)}</td>
                  <td className="py-1.5 px-1.5 border border-slate-300 text-right font-mono">{formatCurrency(cgstTotal)}</td>
                  <td className="py-1.5 px-1.5 border border-slate-300 text-right font-mono">{formatCurrency(sgstTotal)}</td>
                  <td className="py-1.5 px-2 border border-slate-300 text-right font-mono font-black text-slate-950">
                    {formatCurrency(totalAmount)}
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
                <li>{order.dispatchNotes || 'Goods packed & verified at factory dispatch gate.'}</li>
                <li>Weight verified before loading onto transport.</li>
              </ul>
            </div>

            {/* Payment & Balance Summary */}
            <div className="p-2.5 space-y-1 font-mono">
              <p className="font-sans font-extrabold text-slate-900">Payment Summary:</p>
              <div className="flex justify-between text-slate-600">
                <span>Grand Total:</span>
                <span className="font-bold text-slate-900">{formatCurrency(totalAmount)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Amount Paid:</span>
                <span className="font-bold">{formatCurrency(paidAmount)}</span>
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
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-slate-700">UPI: {currentUpiId}</span>
                <button
                  onClick={handleCopyUPI}
                  className="text-[10px] font-bold text-indigo-700 bg-white border border-slate-300 px-1.5 py-0.5 rounded print:hidden cursor-pointer inline-flex items-center gap-0.5"
                >
                  {copiedUpi ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                  <span>{copiedUpi ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              {balanceDue > 0 && (
                <div className="pt-1 flex items-center gap-2">
                  <img src={qrImageUrl} alt="UPI QR" className="w-12 h-12 border border-slate-300 bg-white p-0.5" />
                  <span className="text-[9px] text-slate-500 leading-tight">Scan QR to pay ₹{balanceDue}</span>
                </div>
              )}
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

        {/* Modal Footer (Hidden on Print) */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500 print:hidden">
          <span className="font-mono text-[11px]">Computer-generated Detailed Manufacturing Tax Invoice</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold transition cursor-pointer"
          >
            Close Viewer
          </button>
        </div>
      </div>
    </div>
  );
};

export default ViewInvoiceModal;
