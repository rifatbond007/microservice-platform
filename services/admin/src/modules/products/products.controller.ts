import { callerOf } from '../../middleware';
import { audit } from '../../lib/audit';
import { idParam } from '../../utils/params';
import { respond } from '../../utils/respond';
import { validate, validateQuery } from '../../utils/validate';
import { productsService, type ProductFlag } from './products.service';
import { productQuerySchema, toggleSchema, updateProductSchema } from './products.types';

const toggle = (flag: ProductFlag) =>
  respond(async (req) => {
    const id = idParam(req);
    const input = validate(toggleSchema, req.body ?? {});
    const { product, value } = await productsService.setFlag(callerOf(req), id, flag, input.value);
    await audit(req, {
      action: 'UPDATE_PRODUCT',
      entityType: 'product',
      entityId: id,
      details: { changes: { [flag]: value } },
    });
    return product;
  });

export const productsController = {
  getProducts: respond(async (req) =>
    productsService.findAll(callerOf(req), validateQuery(productQuerySchema, req.query))
  ),

  getProductById: respond(async (req) => productsService.findById(callerOf(req), idParam(req))),

  updateProduct: respond(async (req) => {
    const id = idParam(req);
    const changes = validate(updateProductSchema, req.body);
    const product = await productsService.update(callerOf(req), id, changes);
    await audit(req, { action: 'UPDATE_PRODUCT', entityType: 'product', entityId: id, details: { changes } });
    return product;
  }),

  deleteProduct: respond(async (req) => {
    const id = idParam(req);
    const result = await productsService.delete(callerOf(req), id);
    await audit(req, { action: 'DELETE_PRODUCT', entityType: 'product', entityId: id });
    return result;
  }),

  toggleProductActive: toggle('isActive'),
  toggleProductFeatured: toggle('isFeatured'),
};
