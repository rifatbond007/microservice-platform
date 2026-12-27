import { InterServiceConfig, buildSignedHeaders } from './signature';

export interface ServiceRequestInput {
  method: string;
  /** Path on the target service, without a query string. */
  path: string;
  query?: Record<string, unknown>;
  body?: unknown;
  /** Caller's Authorization header, when the target should resolve the user itself. */
  authorization?: string;
  /** Identity to assert when there is no token. Pass only an already verified id. */
  user?: { id: string; role?: string; email?: string };
  requestId?: string;
}

export interface ServiceRequest {
  method: string;
  /** Path plus query string: exactly what was signed. */
  url: string;
  data?: string;
  headers: Record<string, string>;
}

const queryString = (query: Record<string, unknown> = {}): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.append(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
};

/**
 * Builds a signed service-to-service request. The query string and the
 * serialized body are fixed here so the signed bytes are the sent bytes.
 * Spread the result into axios together with the target's `baseURL`.
 */
export function buildServiceRequest(
  config: InterServiceConfig,
  { method, path, query, body, authorization, user, requestId }: ServiceRequestInput
): ServiceRequest {
  const url = `${path}${queryString(query)}`;
  const data = body === undefined ? undefined : JSON.stringify(body);
  const headers: Record<string, string> = {
    ...buildSignedHeaders(config, { method, path: url, body: data ?? '' }),
  };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (authorization) headers.Authorization = authorization;
  if (user) {
    headers['x-user-id'] = user.id;
    headers['x-user-role'] = user.role ?? 'user';
    if (user.email) headers['x-user-email'] = user.email;
  }
  if (requestId) headers['x-request-id'] = requestId;
  return { method: method.toUpperCase(), url, data, headers };
}
