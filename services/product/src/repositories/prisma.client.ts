import { PrismaClient } from '@prisma/product';

const prisma = new PrismaClient({
  log: ['warn', 'error'],
});

export default prisma;
