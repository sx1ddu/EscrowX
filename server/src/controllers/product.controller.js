import { successResponse } from '../utils/apiResponse.js';
import { uploadImages, deleteImages } from '../utils/upload.js';
import * as productService from '../services/product.service.js';

export const createProduct = async (req, res) => {
  const images = await uploadImages(req.files, { folder: `products/${req.user._id}` });
  let product;
  try {
    product = await productService.createProduct({
      sellerId: req.user._id,
      input: req.valid.body,
      images,
    });
  } catch (err) {
    if (images.length > 0) {
      await deleteImages(images.map((img) => img.publicId)).catch(() => {});
    }
    throw err;
  }
  return successResponse(res, 201, 'Product listed successfully.', { product });
};

export const getProducts = async (req, res) => {
  const data = await productService.searchProducts({
    query: req.valid.query,
    viewer: req.user,
  });
  return successResponse(res, 200, 'Products fetched.', data);
};

export const getProductById = async (req, res) => {
  const product = await productService.getProduct({ productId: req.valid.params.id });
  return successResponse(res, 200, 'Product fetched.', { product });
};

export const updateProduct = async (req, res) => {
  const updated = await productService.updateProduct({
    productId: req.valid.params.id,
    sellerId: req.user._id,
    input: req.valid.body,
  });
  return successResponse(res, 200, 'Product updated.', { product: updated });
};

export const setProductStatus = async (req, res) => {
  const updated = await productService.setSellerStatus({
    productId: req.valid.params.id,
    sellerId: req.user._id,
    status: req.valid.body.status,
  });
  return successResponse(res, 200, 'Product status updated.', { product: updated });
};

export const deleteProduct = async (req, res) => {
  await productService.deleteProduct({
    productId: req.valid.params.id,
    actor: req.user,
  });
  return successResponse(res, 200, 'Product deleted.');
};
