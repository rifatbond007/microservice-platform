import { Prisma } from '@prisma/search';
import prisma from './prisma.client';

export class SearchLogRepository {
  async log(data: {
    userId?: string;
    query: string;
    filters?: Prisma.InputJsonObject;
    resultsCount: number;
  }): Promise<{ id: string }> {
    return prisma.searchLog.create({
      data: {
        userId: data.userId ?? null,
        query: data.query,
        filters: data.filters ?? {},
        resultsCount: data.resultsCount,
      },
      select: { id: true },
    });
  }

  /** Most frequent searches of the last 7 days, ignoring case. */
  async getTrending(limit: number): Promise<Array<{ query: string; count: number }>> {
    const rows = await prisma.$queryRaw<Array<{ query: string; count: bigint }>>`
      SELECT lower(query) AS query, COUNT(*) AS count
      FROM search_logs
      WHERE created_at >= NOW() - INTERVAL '7 days' AND results_count > 0 AND query <> ''
      GROUP BY lower(query)
      ORDER BY count DESC, query ASC
      LIMIT ${limit}`;
    return rows.map((row) => ({ query: row.query, count: Number(row.count) }));
  }

  /** Returns false when the log does not exist or belongs to someone else. */
  async recordClick(logId: string, userId: string, productId: string): Promise<boolean> {
    const { count } = await prisma.searchLog.updateMany({
      where: { id: logId, userId },
      data: { clickedProductId: productId },
    });
    return count > 0;
  }
}

export const searchLogRepository = new SearchLogRepository();
