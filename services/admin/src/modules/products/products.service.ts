import { config } from '../../config';
import { callService } from '../../lib/service-client';
import type { Caller } from '../../middleware';
import type { ProductQueryInput, UpdateProductInput } from './products.types';

export type ProductFlag = 'isActive' | 'isFeatured';

const productCall = <T = unknown>(
  caller: Caller,
  method: string,
  path = '',
  extra: { query?: ProductQueryInput; body?: unknown; internal?: boolean } = {}
) =>
  callService<T>({
    baseURL: config.productService.url,
    method,
    path: `/api/v1/products${path}`,
    ...extra,
    ...caller,
  });

/** The catalogue belongs to the product service; this only forwards. */
export class ProductsService {
  findAll(caller: Caller, query: ProductQueryInput) {
    // Marked internal so inactive products are listed too.
    return productCall(caller, 'GET', '', { query, internal: true });
  }

  findById(caller: Caller, id: string) {
    return productCall(caller, 'GET', `/${id}`);
  }

  update(caller: Caller, id: string, body: UpdateProductInput) {
    return productCall(caller, 'PUT', `/${id}`, { body });
  }

  delete(caller: Caller, id: string) {
    return productCall(caller, 'DELETE', `/${id}`);
  }

  /** Sets the flag to `value`, or flips it when no value is given. */
  async setFlag(caller: Caller, id: string, flag: ProductFlag, value?: boolean) {
    const next =
      value ?? !(await productCall<Record<ProductFlag, boolean>>(caller, 'GET', `/${id}`))[flag];
    return { product: await this.update(caller, id, { [flag]: next }), value: next };
  }
}

export const productsService = new ProductsService();
