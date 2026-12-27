const crypto = require('crypto');
const mongoose = require('mongoose');
const PaymentTransaction = require('../models/PaymentTransaction');

const PROOF_SECRET = process.env.JWT_SECRET || process.env.PROOF_SIGNING_SECRET || 'sahajo_proof_hmac_secret_2026';
const PROOF_MODES_REQUIRING_VALIDATION = new Set(['UPI', 'BANK_TRANSFER', 'CHEQUE']);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_PROOF_BYTES = 5 * 1024 * 1024; // 5MB

const signProofUrl = (proofPath, tenantId = '', ttlSeconds = 900) => {
  if (!proofPath || typeof proofPath !== 'string') return '';
  if (!proofPath.startsWith('/api/approvals/proof/')) return proofPath;
  const proofId = proofPath.split('/').pop().split('?')[0];
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const tenantStr = tenantId ? String(tenantId) : '';
  const hmac = crypto
    .createHmac('sha256', PROOF_SECRET)
    .update(`${proofId}:${expires}:${tenantStr}`)
    .digest('hex');
  return `/api/approvals/proof/${proofId}?expires=${expires}&tenant=${encodeURIComponent(tenantStr)}&sig=${hmac}`;
};

const verifyProofSignature = (proofId, expires, tenantStr, sig) => {
  if (!proofId || !expires || !sig) return false;
  const expNum = Number(expires);
  if (isNaN(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;
  const expected = crypto
    .createHmac('sha256', PROOF_SECRET)
    .update(`${proofId}:${expNum}:${tenantStr || ''}`)
    .digest('hex');
  const a = Buffer.from(String(sig));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

const validatePaymentProofAndDuplicateRef = async ({
  isOwnerOrAdmin,
  paymentMode,
  referenceNo,
  proofAttachmentUrl,
  userFilter = {},
  session = null,
}) => {
  const mode = String(paymentMode || 'CASH').trim().toUpperCase();
  const cleanRef = referenceNo ? String(referenceNo).trim() : '';
  const cleanProof = proofAttachmentUrl ? String(proofAttachmentUrl).trim() : '';

  if (!isOwnerOrAdmin && PROOF_MODES_REQUIRING_VALIDATION.has(mode)) {
    if (!cleanRef) {
      return {
        ok: false,
        status: 400,
        message: `UTR / Transaction ID / Cheque Number is mandatory for ${mode} payments.`,
      };
    }
    if (!cleanProof) {
      return {
        ok: false,
        status: 400,
        message: `Payment proof screenshot or slip is mandatory for ${mode} payments.`,
      };
    }
  }

  // Anti-fraud duplicate reference check within the same tenant
  if (cleanRef && PROOF_MODES_REQUIRING_VALIDATION.has(mode) && mongoose.connection?.readyState === 1) {
    const escaped = cleanRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existing = await PaymentTransaction.findOne({
      ...userFilter,
      referenceNo: { $regex: new RegExp(`^${escaped}$`, 'i') },
      approvalStatus: { $in: ['COMPLETED', 'APPROVED', 'PENDING_APPROVAL'] },
    })
      .select('_id receiptNumber approvalStatus')
      .session(session || null)
      .lean();

    if (existing) {
      return {
        ok: false,
        status: 409,
        message: `Duplicate Reference / UTR "${cleanRef}" is already used in ${existing.approvalStatus === 'PENDING_APPROVAL' ? 'a pending' : 'an approved'} payment (${existing.receiptNumber}).`,
      };
    }
  }

  return { ok: true, cleanRef, cleanProof };
};

module.exports = {
  PROOF_MODES_REQUIRING_VALIDATION,
  ALLOWED_MIME_TYPES,
  MAX_PROOF_BYTES,
  signProofUrl,
  verifyProofSignature,
  validatePaymentProofAndDuplicateRef,
};
