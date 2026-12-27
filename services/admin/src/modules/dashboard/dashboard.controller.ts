import { callerOf } from '../../middleware';
import { respond } from '../../utils/respond';
import { validateQuery } from '../../utils/validate';
import { dashboardService } from './dashboard.service';
import { dashboardStatsSchema } from './dashboard.types';

export const dashboardController = {
  getStats: respond(async (req) =>
    dashboardService.getStats(callerOf(req), validateQuery(dashboardStatsSchema, req.query).period)
  ),
  getActivity: respond(() => dashboardService.getActivity()),
};
