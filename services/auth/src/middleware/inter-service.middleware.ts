import { interService } from '../lib/inter-service';

/**
 * Rejects every /api/v1/auth request that lacks a valid gateway or service
 * HMAC signature. Login and registration are included: browsers reach them
 * through the gateway, which signs what it forwards.
 */
export const verifyInterService = interService.middleware();
