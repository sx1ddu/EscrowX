import nodemailer from 'nodemailer';
import logger from './logger.js';
import { formatPaise } from './money.js';

let customSender = null;

export function setEmailSender(sender) {
  customSender = sender;
}

let cachedTransporter = null;

function getTransporter() {
  if (!process.env.SMTP_HOST) return null;
  if (!cachedTransporter) {
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    cachedTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      // Port 465 is implicit TLS; 587/25 upgrade with STARTTLS.
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return cachedTransporter;
}

/** Escapes text before it is placed into an HTML email body. */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function displayAmount(data) {
  if (typeof data === 'number' && Number.isSafeInteger(data)) {
    return formatPaise(data);
  }
  if (data && typeof data.amountInPaise === 'number' && Number.isSafeInteger(data.amountInPaise)) {
    return formatPaise(data.amountInPaise);
  }
  if (data && data.amount !== undefined) {
    return `₹${data.amount}`;
  }
  return '₹0.00';
}

const emailTemplates = {
  otp: (otp) => ({
    subject: 'Your EscrowX OTP Code',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Your OTP is:</p>
      <h1 style="letter-spacing:8px;color:#111;">${esc(otp)}</h1>
      <p>Expires in 10 minutes. Do not share this with anyone.</p>
    </div>`,
  }),
  orderPlaced: (order) => ({
    subject: `Order Confirmed #${esc(order._id)}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Your order has been placed and payment is held in escrow.</p>
      <p><strong>Order ID:</strong> ${esc(order._id)}</p>
      <p><strong>Amount:</strong> ${displayAmount(order)}</p>
      <p>Funds will be released to seller only after you confirm delivery.</p>
    </div>`,
  }),
  fundsReleased: (data) => ({
    subject: 'Funds Released to Your Wallet!',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Great news! ${displayAmount(data)} has been credited to your available EscrowX balance.</p>
    </div>`,
  }),
  buyerRefunded: (data) => ({
    subject: 'Refund Initiated to Your Original Payment Method',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>A refund of ${displayAmount(data)} has been initiated to your original payment method.</p>
    </div>`,
  }),
  paymentRefundInitiated: (data) => ({
    subject: 'Automatic Refund Initiated for Late or Mismatched Capture',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>A captured payment of ${displayAmount(data)} could not be applied to an active order and is being refunded automatically.</p>
    </div>`,
  }),
  refundProcessed: (data) => ({
    subject: 'Your EscrowX Refund Has Been Processed',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Your refund of ${displayAmount(data)} has been processed by the payment gateway.</p>
    </div>`,
  }),
  payoutCompleted: (data) => ({
    subject: 'Payout Transferred to Your Bank Account',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Your withdrawal of ${displayAmount(data)} has been completed.${data?.bankReference ? ` Reference: ${esc(data.bankReference)}` : ''}</p>
    </div>`,
  }),
  payoutFailed: (data) => ({
    subject: 'Payout Could Not Be Completed — Balance Restored',
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Your withdrawal of ${displayAmount(data)} could not be completed and the funds have been restored to your available balance.</p>
    </div>`,
  }),
  disputeRaised: (disputeId) => ({
    subject: `Dispute Raised #${esc(disputeId)}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>A dispute has been raised for your order. Our team will review within 48 hours.</p>
    </div>`,
  }),
  adminAlert: ({ kind, message }) => ({
    subject: `[EscrowX Alert] ${esc(kind)}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#dc2626;">EscrowX Operational Alert</h2>
      <p><strong>Kind:</strong> ${esc(kind)}</p>
      <p>${esc(message || 'Please inspect the admin queue.')}</p>
    </div>`,
  }),
};

/**
 * Sends a templated email.
 *
 * - throwOnError=false (default, used for interactive auth flows): failures are
 *   logged and the function resolves false, so registration still succeeds and
 *   the user can press "resend code".
 * - throwOnError=true (outbox EMAIL events): failures throw, so the outbox
 *   retries with back-off instead of marking an unsent email as done.
 *
 * Without SMTP configured, outside production, OTP codes are printed to the
 * server log so a fresh local install can verify accounts. Production never logs them.
 */
export const sendEmail = async ({ to, template, data }, { throwOnError = false } = {}) => {
  try {
    const builder = emailTemplates[template];
    if (!builder) {
      logger.warn(`Unknown email template [${template}]`);
      return false;
    }
    const { subject, html } = builder(data);
    if (customSender) {
      await customSender({ to, template, data, subject, html });
      return true;
    }
    const transporter = getTransporter();
    if (!transporter) {
      if (template === 'otp' && process.env.NODE_ENV !== 'production') {
        logger.warn(`[DEV ONLY] SMTP not configured. OTP for ${to}: ${data}`);
      } else {
        logger.warn(`SMTP_HOST not configured; skipping email [${template}]`);
      }
      return false;
    }
    await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, html });
    logger.info(`Email sent [${template}]`);
    return true;
  } catch (err) {
    logger.error(`Email failed [${template}]: ${err.message}`);
    if (throwOnError) throw err;
    return false;
  }
};
