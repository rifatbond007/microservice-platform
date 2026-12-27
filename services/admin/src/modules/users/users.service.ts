import { config } from '../../config';
import { callService } from '../../lib/service-client';
import type { Caller } from '../../middleware';
import type { UpdateUserInput, UserQueryInput } from './users.types';

const authAdmin = (caller: Caller, method: string, path: string, extra: { query?: UserQueryInput; body?: unknown } = {}) =>
  callService<unknown>({
    baseURL: config.authService.url,
    method,
    path: `/api/v1/auth/admin${path}`,
    ...extra,
    ...caller,
  });

/** Accounts belong to auth and addresses to user; this only forwards. */
export class UsersService {
  findAll(caller: Caller, query: UserQueryInput) {
    return authAdmin(caller, 'GET', '/users', { query });
  }

  findById(caller: Caller, id: string) {
    return authAdmin(caller, 'GET', `/users/${id}`);
  }

  update(caller: Caller, id: string, body: UpdateUserInput) {
    return authAdmin(caller, 'PUT', `/users/${id}`, { body });
  }

  deactivate(caller: Caller, id: string) {
    return authAdmin(caller, 'DELETE', `/users/${id}`);
  }

  decideSeller(caller: Caller, id: string, decision: 'approve' | 'reject') {
    return authAdmin(caller, 'POST', `/seller-requests/${id}/${decision}`);
  }

  getAddresses(caller: Caller, id: string) {
    return callService<unknown>({
      baseURL: config.userService.url,
      method: 'GET',
      path: `/api/v1/users/admin/${id}/addresses`,
      ...caller,
    });
  }
}

export const usersService = new UsersService();
