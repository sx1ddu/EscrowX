import express from 'express';
import {
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  setProductStatus,
  deleteProduct,
} from '../controllers/product.controller.js';
import { protect, authorize, optionalAuth } from '../middlewares/auth.middleware.js';
import { imageUpload } from '../utils/upload.js';
import { validate } from '../middlewares/validate.js';
import { idParams } from '../validators/common.js';
import {
  createProductBody,
  updateProductBody,
  productStatusBody,
  listProductsQuery,
} from '../validators/product.schemas.js';

const router = express.Router();

router.get('/', optionalAuth, validate({ query: listProductsQuery }), getProducts);
router.get('/:id', validate({ params: idParams }), getProductById);
router.post(
  '/',
  protect,
  authorize('seller', 'admin'),
  imageUpload.array('images', 5),
  validate({ body: createProductBody }),
  createProduct
);
router.put(
  '/:id',
  protect,
  authorize('seller', 'admin'),
  validate({ params: idParams, body: updateProductBody }),
  updateProduct
);
router.patch(
  '/:id/status',
  protect,
  authorize('seller'),
  validate({ params: idParams, body: productStatusBody }),
  setProductStatus
);
router.delete('/:id', protect, validate({ params: idParams }), deleteProduct);

export default router;
