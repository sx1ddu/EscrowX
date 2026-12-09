export const queryKeys = {
  products: {
    all: ['products'],
    list: (filters) => ['products', 'list', filters],
    detail: (id) => ['products', 'detail', id],
    myListings: (filters) => ['products', 'my', filters],
  },
  orders: {
    all: ['orders'],
    list: (filters) => ['orders', 'list', filters],
    detail: (id) => ['orders', 'detail', id],
  },
  wallet: {
    summary: ['wallet', 'summary'],
    statement: ['wallet', 'statement'],
    payouts: ['wallet', 'payouts'],
    refunds: ['wallet', 'refunds'],
  },
  disputes: {
    all: ['disputes'],
    list: (filters) => ['disputes', 'list', filters],
  },
  chats: {
    all: ['chats'],
    detail: (id) => ['chats', 'detail', id],
    messages: (id) => ['chats', 'messages', id],
  },
  reviews: {
    user: (userId) => ['reviews', 'user', userId],
  },
  admin: {
    stats: ['admin', 'stats'],
    users: (filters) => ['admin', 'users', filters],
    products: (filters) => ['admin', 'products', filters],
    orders: (filters) => ['admin', 'orders', filters],
    payouts: (filters) => ['admin', 'payouts', filters],
    refunds: (filters) => ['admin', 'refunds', filters],
    reconciliation: ['admin', 'reconciliation'],
    auditLogs: (filters) => ['admin', 'auditLogs', filters],
  },
};
