import axios from 'axios';
import { AppError } from '@ecommerce/common';
import { buildServiceRequest } from './inter-service';
import { logger } from './logger';

type ServiceRequestInput = Parameters<typeof buildServiceRequest>[0];

export interface ServiceCall extends ServiceRequestInput {
  baseURL: string;
  /** Marks a call to an internal-only endpoint of the target service. */
  internal?: boolean;
}

/**
 * Signed call to another service. Returns the envelope's `data`. The target's
 * 4xx answers keep their status and code; anything else becomes a 503, never
 * an empty result.
 */
export const callService = async <T>({ baseURL, internal, ...input }: ServiceCall): Promise<T> => {
  const request = buildServiceRequest(input);
  if (internal) request.headers['x-internal-service'] = 'admin';
  try {
    const response = await axios.request<{ data: T }>({ baseURL, timeout: 5000, ...request });
    return response.data.data;
  } catch (error) {
    const response = axios.isAxiosError(error) ? error.response : undefined;
    const upstream = response?.data?.error as
      | { code?: string; message?: string; details?: Record<string, unknown> }
      | undefined;
    // A rejected signature is our misconfiguration, not the caller's 401.
    const signatureRejected = Boolean(upstream?.code?.startsWith('INTER_SERVICE_'));
    if (response && response.status >= 400 && response.status < 500 && !signatureRejected) {
      throw new AppError(
        response.status,
        upstream?.code || 'UPSTREAM_ERROR',
        upstream?.message || 'The request was rejected',
        true,
        upstream?.details
      );
    }
    logger.error('Service call failed', {
      target: baseURL,
      method: input.method,
      path: input.path,
      status: response?.status,
      code: upstream?.code,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new AppError(503, 'UPSTREAM_UNAVAILABLE', 'A required service is unavailable, please try again');
  }
};
