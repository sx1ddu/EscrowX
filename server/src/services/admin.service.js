import User from '../models/user.model.js';
import Order from '../models/order.model.js';
import Product from '../models/product.model.js';
import Dispute from '../models/dispute.model.js';
import LegacyTransaction from '../models/legacyTransaction.model.js';
import LedgerService from './ledger.service.js';
import { cursorQuery, toPage } from '../utils/pagination.js';

export async function getDashboardStats() {
  const [users, products, orders, disputes, platformFeesInPaise] = await Promise.all([
    User.countDocuments(),
    Product.countDocuments({ status: 'active' }),
    Order.countDocuments(),
    Dispute.countDocuments({ status: { $in: ['open', 'under_review'] } }),
    LedgerService.getAccountBalance('revenue:platform_fees'),
  ]);
  const gmvAgg = await Order.aggregate([
    { $match: { escrowStatus: 'released' } },
    {
      $group: {
        _id: null,
        gmvInPaise: { $sum: '$amountInPaise' },
        feesInPaise: { $sum: '$feeInPaise' },
      },
    },
  ]);

  return {
    users,
    products,
    orders,
    disputes,
    gmvInPaise: gmvAgg[0]?.gmvInPaise || 0,
    platformFeesInPaise: platformFeesInPaise || gmvAgg[0]?.feesInPaise || 0,
  };
}

export async function listUsers({ search, role, cursor, limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const base = {};
  if (role) base.role = role;
  if (search) {
    const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    base.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { email: { $regex: escaped, $options: 'i' } },
    ];
  }
  const rows = await User.find(cursorQuery(base, cursor))
    .select('-password -refreshTokens -otp')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  return toPage(rows, safeLimit);
}

export async function listProductsForAdmin({ status, cursor, limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const base = status ? { status } : {};
  const rows = await Product.find(cursorQuery(base, cursor))
    .populate('seller', 'name email')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  return toPage(rows, safeLimit);
}

export async function listOrdersForAdmin({ status, cursor, limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const base = status ? { escrowStatus: status } : {};
  const rows = await Order.find(cursorQuery(base, cursor))
    .populate('buyer seller', 'name email')
    .populate('product', 'title priceInPaise')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  return toPage(rows, safeLimit);
}

export async function listLegacyTransactions({ userId, cursor, limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const base = userId ? { user: userId } : {};
  const rows = await LegacyTransaction.find(cursorQuery(base, cursor))
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  return toPage(rows, safeLimit);
}
