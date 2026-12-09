import User from '../models/user.model.js';
import { notifyUser, getIO } from '../sockets/index.js';
import { sendEmail } from '../utils/email.js';
import logger from '../utils/logger.js';

let overrides = {};

export function setNotificationOverrides(custom = {}) {
  overrides = custom;
}

export async function handleNotify({ userIds = [], event, data }) {
  const fn = overrides.notifyUser || notifyUser;
  for (const userId of userIds) {
    fn(String(userId), event, data);
  }
}

export async function handleEmail({ toUserId, to, template, data }) {
  let recipient = to;
  if (!recipient && toUserId) {
    const user = await User.findById(toUserId).select('email').lean();
    recipient = user?.email;
  }
  if (!recipient) {
    logger.warn(`[Notification] Missing email recipient for template ${template}`);
    return;
  }
  const fn = overrides.sendEmail || sendEmail;
  // throwOnError: an SMTP failure keeps the outbox event pending for retry.
  await fn({ to: recipient, template, data }, { throwOnError: true });
}

export async function handleAdminAlert({ kind, refs = {}, message }) {
  logger.warn(`[ADMIN_ALERT:${kind}] ${message || ''}`, { kind, refs });
  const io = getIO();
  if (io) {
    io.to('role:admin').emit('ADMIN_ALERT', { kind, refs, message });
  }
  const adminEmail = process.env.ADMIN_ALERT_EMAIL;
  if (adminEmail) {
    const fn = overrides.sendEmail || sendEmail;
    await fn({
      to: adminEmail,
      template: 'adminAlert',
      data: { kind, refs, message },
    }).catch((err) => {
      logger.error(`Failed to send ADMIN_ALERT email: ${err.message}`);
    });
  }
}
