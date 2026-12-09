import mongoose from 'mongoose';
import Product from '../models/product.model.js';
import Order from '../models/order.model.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { enqueueOutbox } from './outbox.service.js';
import { writeAudit } from './audit.service.js';
import { runInTransaction } from '../db/transaction.js';
import { getCached, setCached, bumpVersion } from './productCache.js';

const NON_TERMINAL_ORDER_STATUSES = ['pending', 'funded', 'delivered', 'disputed'];

const SORT_MAP = {
  newest: { createdAt: -1 },
  price_asc: { priceInPaise: 1, createdAt: -1 },
  price_desc: { priceInPaise: -1, createdAt: -1 },
};

function normalizeTags(tags) {
  if (Array.isArray(tags)) {
    return tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof tags === 'string') {
    return tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

/**
 * Creates a product listing. Optionally queues asynchronous AI description generation via outbox.
 */
export async function createProduct({ sellerId, input, images = [] }) {
  assertObjectId(sellerId, 'sellerId');
  const wantsAi =
    input.generateAiDescription === true || input.generateAiDescription === 'true';

  const product = await runInTransaction(async (session) => {
    const [created] = await Product.create(
      [
        {
          seller: sellerId,
          title: input.title,
          description: input.description,
          priceInPaise: input.priceInPaise,
          category: input.category,
          condition: input.condition || 'good',
          images,
          location: input.location || {
            city: input.city,
            state: input.state,
            pincode: input.pincode,
          },
          tags: normalizeTags(input.tags),
          aiDescriptionStatus: wantsAi ? 'pending' : 'none',
        },
      ],
      { session }
    );

    const outboxEvents = [
      {
        type: 'INVALIDATE_PRODUCT_CACHE',
        payload: { productId: String(created._id) },
        dedupeKey: `cache_bump_create:${created._id}`,
      },
    ];
    if (wantsAi) {
      outboxEvents.push({
        type: 'AI_GENERATE_DESCRIPTION',
        payload: { productId: String(created._id) },
        dedupeKey: `ai_desc:${created._id}`,
      });
    }

    await enqueueOutbox(outboxEvents, session);
    return created;
  });

  await bumpVersion();
  return product;
}

/**
 * Updates allow-listed product fields. Rejects price changes while a non-terminal order exists.
 */
export async function updateProduct({ productId, sellerId, input }) {
  assertObjectId(productId, 'productId');
  assertObjectId(sellerId, 'sellerId');

  const product = await Product.findById(productId);
  if (!product || product.status === 'deleted') {
    throw Errors.notFound('Product');
  }
  if (product.seller.toString() !== String(sellerId)) {
    throw Errors.forbidden('Not your product.');
  }

  const allowedUpdates = {};
  const allowList = [
    'title',
    'description',
    'priceInPaise',
    'category',
    'condition',
    'location',
    'tags',
  ];
  for (const key of allowList) {
    if (input[key] !== undefined) {
      allowedUpdates[key] = input[key];
    }
  }

  if (
    allowedUpdates.priceInPaise !== undefined &&
    allowedUpdates.priceInPaise !== product.priceInPaise
  ) {
    const activeOrder = await Order.findOne({
      product: product._id,
      escrowStatus: { $in: NON_TERMINAL_ORDER_STATUSES },
    }).lean();
    if (activeOrder) {
      throw Errors.conflict(
        'INVALID_STATE_TRANSITION',
        'Cannot change price while an active order exists for this product.'
      );
    }
  }

  const updated = await Product.findOneAndUpdate(
    { _id: product._id, seller: sellerId, status: { $ne: 'deleted' } },
    { $set: allowedUpdates },
    { returnDocument: 'after', runValidators: true }
  );

  await bumpVersion();
  return updated;
}

/**
 * Seller toggle between active and paused when no non-terminal order exists.
 */
export async function setSellerStatus({ productId, sellerId, status }) {
  assertObjectId(productId, 'productId');
  assertObjectId(sellerId, 'sellerId');

  const product = await Product.findById(productId);
  if (!product || product.status === 'deleted') {
    throw Errors.notFound('Product');
  }
  if (product.seller.toString() !== String(sellerId)) {
    throw Errors.forbidden('Not your product.');
  }

  const activeOrder = await Order.findOne({
    product: product._id,
    escrowStatus: { $in: NON_TERMINAL_ORDER_STATUSES },
  }).lean();
  if (activeOrder) {
    throw Errors.conflict(
      'PRODUCT_UNAVAILABLE',
      'Cannot change product status while a non-terminal order exists.'
    );
  }

  // Only listings that are currently active or paused can be toggled. A 'sold'
  // listing either has an order in progress (claimed atomically by
  // claimForOrder) or was sold and released, and must not be relisted.
  const updated = await Product.findOneAndUpdate(
    { _id: product._id, seller: sellerId, status: { $in: ['active', 'paused'] } },
    { $set: { status } },
    { returnDocument: 'after', runValidators: true }
  );

  if (!updated) {
    throw Errors.conflict(
      'PRODUCT_UNAVAILABLE',
      `A ${product.status} listing cannot be changed to ${status}.`
    );
  }

  await bumpVersion();
  return updated;
}

/**
 * Soft-deletes a product if the caller owns it (or is admin) and no non-terminal order exists.
 */
export async function deleteProduct({ productId, actor }) {
  assertObjectId(productId, 'productId');

  const product = await Product.findById(productId);
  if (!product || product.status === 'deleted') {
    throw Errors.notFound('Product');
  }
  if (
    actor.role !== 'admin' &&
    product.seller.toString() !== String(actor.userId || actor._id)
  ) {
    throw Errors.forbidden('Not authorized.');
  }

  const updated = await runInTransaction(async (session) => {
    // The order check and the status write share one transaction, so a buyer
    // claiming the product concurrently causes a write conflict and a retry
    // that then sees the new order, instead of deleting a product mid-purchase.
    const activeOrder = await Order.findOne({
      product: product._id,
      escrowStatus: { $in: NON_TERMINAL_ORDER_STATUSES },
    })
      .session(session)
      .lean();
    if (activeOrder) {
      throw Errors.conflict(
        'PRODUCT_UNAVAILABLE',
        'Cannot delete product while a non-terminal order exists.'
      );
    }
    const doc = await Product.findOneAndUpdate(
      { _id: product._id, status: { $ne: 'deleted' } },
      { $set: { status: 'deleted' } },
      { returnDocument: 'after', session }
    );
    if (!doc) throw Errors.notFound('Product');
    await writeAudit(
      {
        action: 'PRODUCT_DELETED',
        actor: {
          kind: 'user',
          userId: String(actor.userId || actor._id),
          role: actor.role || 'seller',
        },
        target: { type: 'product', id: String(product._id) },
        before: { status: product.status },
        after: { status: 'deleted' },
      },
      session
    );
    await enqueueOutbox(
      [
        {
          type: 'INVALIDATE_PRODUCT_CACHE',
          payload: { productId: String(product._id) },
          dedupeKey: `cache_bump_del:${product._id}`,
        },
      ],
      session
    );
    return doc;
  });

  await bumpVersion();
  return updated;
}

/**
 * Atomically reserves an active product for an order inside a transaction.
 */
export async function claimForOrder(productId, buyerId, session) {
  if (!session) {
    throw new Error('claimForOrder requires a MongoDB session');
  }
  assertObjectId(productId, 'productId');
  assertObjectId(buyerId, 'buyerId');

  const claimed = await Product.findOneAndUpdate(
    {
      _id: productId,
      status: 'active',
      seller: { $ne: new mongoose.Types.ObjectId(String(buyerId)) },
    },
    { $set: { status: 'sold' } },
    { returnDocument: 'after', session }
  );

  if (claimed) {
    return claimed;
  }

  const existing = await Product.findById(productId).session(session).lean();
  if (!existing || existing.status === 'deleted') {
    throw Errors.notFound('Product');
  }
  if (String(existing.seller) === String(buyerId)) {
    throw Errors.unprocessable('CANNOT_BUY_OWN_PRODUCT', 'Cannot buy your own product.');
  }
  throw Errors.conflict('PRODUCT_UNAVAILABLE', 'Product is not available for purchase.');
}

/**
 * Transitions product availability within an order/escrow transaction.
 */
export async function setAvailability({ productId, to, expectedFrom = ['sold'] }, session) {
  if (!session) {
    throw new Error('setAvailability requires a MongoDB session');
  }
  assertObjectId(productId, 'productId');

  const allowedFrom = Array.isArray(expectedFrom) ? expectedFrom : [expectedFrom];
  const updated = await Product.findOneAndUpdate(
    { _id: productId, status: { $in: allowedFrom } },
    { $set: { status: to } },
    { returnDocument: 'after', session }
  );
  return updated;
}

/**
 * Searches public or seller-scoped listings with fail-open versioned cache.
 */
export async function searchProducts({ query, viewer } = {}) {
  const {
    search,
    category,
    minPriceInPaise,
    maxPriceInPaise,
    condition,
    seller,
    status,
    sort = 'newest',
    page = 1,
    limit = 12,
  } = query || {};

  let sellerId = null;
  if (seller === 'me') {
    if (!viewer) {
      throw Errors.unauthorized('Authentication required to view your listings.');
    }
    sellerId = String(viewer._id || viewer.id);
  } else if (seller) {
    sellerId = String(seller);
  }

  const isSellerQuery = Boolean(sellerId);
  const cachePayload = {
    search,
    category,
    minPriceInPaise,
    maxPriceInPaise,
    condition,
    sort,
    page,
    limit,
  };
  const cacheKey = `list:${JSON.stringify(cachePayload)}`;

  if (!isSellerQuery) {
    const cached = await getCached(cacheKey);
    if (cached) {
      return { ...cached, cached: true };
    }
  }

  // Only the owner (seller=me) may list their non-active listings; everyone
  // else, including a seller-filtered public storefront, sees active ones only.
  const isOwnerQuery = seller === 'me';
  const filter = {};
  if (sellerId) {
    filter.seller = sellerId;
    filter.status = isOwnerQuery ? status || { $ne: 'deleted' } : 'active';
  } else {
    filter.status = 'active';
  }

  if (search) filter.$text = { $search: search };
  if (category) filter.category = category;
  if (condition) filter.condition = condition;
  if (minPriceInPaise !== undefined || maxPriceInPaise !== undefined) {
    filter.priceInPaise = {};
    if (minPriceInPaise !== undefined) filter.priceInPaise.$gte = minPriceInPaise;
    if (maxPriceInPaise !== undefined) filter.priceInPaise.$lte = maxPriceInPaise;
  }

  const sortSpec = SORT_MAP[sort] || SORT_MAP.newest;
  const skip = (page - 1) * limit;

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('seller', 'name avatar rating')
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
  ]);

  const result = {
    products,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };

  if (!isSellerQuery) {
    await setCached(cacheKey, result, 60);
  }

  return result;
}

/**
 * Fetches a single non-deleted product and increments views (unless skipIncrement).
 */
export async function getProduct({ productId, skipIncrement = false } = {}) {
  assertObjectId(productId, 'productId');

  const product = skipIncrement
    ? await Product.findById(productId)
        .populate('seller', 'name avatar rating totalSales bio')
        .lean()
    : await Product.findOneAndUpdate(
        { _id: productId, status: { $ne: 'deleted' } },
        { $inc: { views: 1 } },
        { returnDocument: 'after' }
      )
        .populate('seller', 'name avatar rating totalSales bio')
        .lean();

  if (!product || product.status === 'deleted') {
    throw Errors.notFound('Product');
  }
  return product;
}

/**
 * Updates AI description fields (used by AI worker only).
 */
export async function setAiDescription({ productId, aiDescription, status }) {
  assertObjectId(productId, 'productId');
  return Product.findByIdAndUpdate(
    productId,
    {
      $set: {
        ...(aiDescription !== undefined ? { aiDescription } : {}),
        aiDescriptionStatus: status,
      },
    },
    { returnDocument: 'after' }
  );
}
