import nodemailer from 'nodemailer';
import logger from './logger.js';
import { formatPaise } from './money.js';

let customSender = null;

export function setEmailSender(sender) {
  customSender = sender;
}

function getTransporter() {
  if (!process.env.SMTP_HOST) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: false,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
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
      <h1 style="letter-spacing:8px;color:#111;">${otp}</h1>
      <p>Expires in 10 minutes. Do not share this with anyone.</p>
    </div>`,
  }),
  orderPlaced: (order) => ({
    subject: `Order Confirmed #${order._id}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>Your order has been placed and payment is held in escrow.</p>
      <p><strong>Order ID:</strong> ${order._id}</p>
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
      <p>Your withdrawal of ${displayAmount(data)} has been completed.${data?.bankReference ? ` Reference: ${data.bankReference}` : ''}</p>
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
    subject: `Dispute Raised #${disputeId}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#6366f1;">EscrowX</h2>
      <p>A dispute has been raised for your order. Our team will review within 48 hours.</p>
    </div>`,
  }),
  adminAlert: ({ kind, message }) => ({
    subject: `[EscrowX Alert] ${kind}`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:auto;">
      <h2 style="color:#dc2626;">EscrowX Operational Alert</h2>
      <p><strong>Kind:</strong> ${kind}</p>
      <p>${message || 'Please inspect the admin queue.'}</p>
    </div>`,
  }),
};

export const sendEmail = async ({ to, template, data }) => {
  try {
    const builder = emailTemplates[template];
    if (!builder) {
      logger.warn(`Unknown email template [${template}]`);
      return;
    }
    const { subject, html } = builder(data);
    if (customSender) {
      await customSender({ to, template, data, subject, html });
      return;
    }
    const transporter = getTransporter();
    if (!transporter) {
      logger.warn(`SMTP_HOST not configured; skipping email [${template}]`);
      return;
    }
    await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, html });
    logger.info(`Email sent [${template}]`);
  } catch (err) {
    logger.error(`Email failed: ${err.message}`);
  }
};
