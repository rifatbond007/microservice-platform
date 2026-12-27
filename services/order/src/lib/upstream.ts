import axios from 'axios';
import { AppError, NotFoundError, ServiceUnavailableError } from '@ecommerce/common';
import type { ServiceRequestInput } from '@ecommerce/inter-service';
import { config } from '../config';
import { buildServiceRequest } from './inter-service';
import { logger } from './logger';

export interface Caller {
  userId: string;
  email: string;
  role: string;
}

export interface StockLine {
  productId: string;
  variantId?: string;
  quantity: number;
}

/**
 * Signed call to another service. Its 4xx answers keep their status and code;
 * a 401, 5xx, timeout or refused connection becomes 503.
 */
async function call<T>(
  name: string,
  baseURL: string,
  request: ServiceRequestInput,
  headers: Record<string, string> = {}
): Promise<T> {
  const signed = buildServiceRequest(request);
  try {
    const response = await axios.request({
      baseURL,
      timeout: 5000,
      ...signed,
      headers: { ...signed.headers, ...headers },
    });
    return response.data?.data as T;
  } catch (error) {
    if (!axios.isAxiosError(error)) throw error;
    const status = error.response?.status;
    const upstream = error.response?.data?.error;
    if (status && status >= 400 && status < 500 && status !== 401 && status !== 429) {
      throw new AppError(status, upstream?.code ?? 'UPSTREAM_ERROR', upstream?.message ?? `${name} rejected the request`, true, upstream?.details);
    }
    logger.error(`${name} call failed`, { path: request.path, status, error: error.message });
    throw new ServiceUnavailableError(`${name} is unavailable`);
  }
}

const asUser = (caller: Caller) => ({ id: caller.userId, role: caller.role, email: caller.email });

export const getCart = (caller: Caller, cartId: string) =>
  call<any>('Cart service', config.cartService.url, {
    method: 'GET',
    path: `/api/v1/carts/${cartId}`,
    user: asUser(caller),
  });

export const clearCart = (caller: Caller, cartId: string) =>
  call<unknown>('Cart service', config.cartService.url, {
    method: 'DELETE',
    path: `/api/v1/carts/${cartId}/clear`,
    user: asUser(caller),
  });

/** 404 unless the address belongs to the caller. */
export const getAddress = (caller: Caller, addressId: string) =>
  call<any>('User service', config.userService.url, {
    method: 'GET',
    path: `/api/v1/users/me/addresses/${addressId}`,
    user: asUser(caller),
  });

export async function getProduct(productId: string) {
  const product = await call<any>('Product service', config.productService.url, {
    method: 'GET',
    path: `/api/v1/products/${productId}`,
  });
  if (!product?.isActive) throw new NotFoundError('Product');
  return product;
}

/** Idempotent on the product side per order and direction. */
export const moveStock = (direction: 'deduct' | 'restore', orderId: string, items: StockLine[]) =>
  call<unknown>(
    'Product service',
    config.productService.url,
    { method: 'POST', path: `/api/v1/products/internal/stock/${direction}`, body: { orderId, items } },
    { 'x-internal-service': 'order' }
  );
