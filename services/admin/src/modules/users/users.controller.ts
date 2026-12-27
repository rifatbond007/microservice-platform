import { callerOf } from '../../middleware';
import { audit } from '../../lib/audit';
import { idParam } from '../../utils/params';
import { respond } from '../../utils/respond';
import { validate, validateQuery } from '../../utils/validate';
import { usersService } from './users.service';
import { updateUserSchema, userQuerySchema } from './users.types';

const decideSeller = (decision: 'approve' | 'reject') =>
  respond(async (req) => {
    const id = idParam(req);
    const result = await usersService.decideSeller(callerOf(req), id, decision);
    await audit(req, { action: `${decision.toUpperCase()}_SELLER`, entityType: 'user', entityId: id });
    return result;
  });

export const usersController = {
  getUsers: respond((req) =>
    usersService.findAll(callerOf(req), validateQuery(userQuerySchema, req.query))
  ),

  getUserById: respond(async (req) => usersService.findById(callerOf(req), idParam(req))),

  updateUser: respond(async (req) => {
    const id = idParam(req);
    const changes = validate(updateUserSchema, req.body);
    const user = await usersService.update(callerOf(req), id, changes);
    await audit(req, { action: 'UPDATE_USER', entityType: 'user', entityId: id, details: { changes } });
    return user;
  }),

  deleteUser: respond(async (req) => {
    const id = idParam(req);
    const user = await usersService.deactivate(callerOf(req), id);
    await audit(req, { action: 'DEACTIVATE_USER', entityType: 'user', entityId: id });
    return user;
  }),

  getUserAddresses: respond(async (req) => usersService.getAddresses(callerOf(req), idParam(req))),

  approveSeller: decideSeller('approve'),
  rejectSeller: decideSeller('reject'),
};
