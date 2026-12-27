import prisma from './prisma.client';

export class SettingsRepository {
  async findByKey(key: string) {
    return prisma.systemSetting.findUnique({ where: { key } });
  }

  async findAll(where: { category?: string; isPublic?: boolean } = {}) {
    return prisma.systemSetting.findMany({
      where,
      orderBy: [{ category: 'asc' }, { key: 'asc' }],
    });
  }

  async upsertMany(
    settings: { key: string; value: string; type?: string; category?: string; isPublic?: boolean }[]
  ) {
    return prisma.$transaction(
      settings.map(({ key, value, type, category, isPublic }) =>
        prisma.systemSetting.upsert({
          where: { key },
          update: { value, type, category, isPublic },
          create: { key, value, type, category, isPublic },
        })
      )
    );
  }

  async delete(key: string) {
    return prisma.systemSetting.delete({ where: { key } });
  }
}

export const settingsRepository = new SettingsRepository();
