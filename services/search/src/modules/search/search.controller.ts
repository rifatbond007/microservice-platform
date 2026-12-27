import { Response, NextFunction } from 'express';
import { searchService } from './search.service';
import { AuthenticatedRequest } from '../../middleware';
import type { SearchQuery } from './search.validator';

export class SearchController {
  async search(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const data = await searchService.search(req.query as unknown as SearchQuery, req.user?.userId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async getSuggestions(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { q, limit } = req.query as unknown as { q: string; limit: number };
      res.status(200).json({ success: true, data: await searchService.getSuggestions(q, limit) });
    } catch (error) {
      next(error);
    }
  }

  async getTrending(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { limit } = req.query as unknown as { limit: number };
      res.status(200).json({ success: true, data: await searchService.getTrending(limit) });
    } catch (error) {
      next(error);
    }
  }

  async logClick(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { productId, logId } = req.body;
      await searchService.logClick(req.user!.userId, productId, logId);
      res.status(200).json({ success: true, data: { recorded: Boolean(logId) } });
    } catch (error) {
      next(error);
    }
  }
}

export const searchController = new SearchController();
