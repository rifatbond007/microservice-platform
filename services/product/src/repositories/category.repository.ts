import prisma from './prisma.client';

export interface CreateCategoryData {
  name: string;
  slug: string;
  description?: string;
  imageUrl?: string;
  parentId?: string;
  isActive?: boolean;
  displayOrder?: number;
}

export interface UpdateCategoryData {
  name?: string;
  slug?: string;
  description?: string | null;
  imageUrl?: string | null;
  parentId?: string | null;
  isActive?: boolean;
  displayOrder?: number;
}

// Only products a shopper can actually see are counted.
const _count = { select: { products: { where: { isActive: true } } } };

export class CategoryRepository {
  async findById(id: string) {
    return prisma.category.findUnique({
      where: { id },
      include: {
        parent: { include: { _count } },
        children: { include: { _count }, orderBy: { displayOrder: 'asc' } },
        _count,
      },
    });
  }

  async findBySlug(slug: string) {
    return prisma.category.findUnique({
      where: { slug },
      include: {
        parent: { include: { _count } },
        _count,
        children: {
          where: { isActive: true },
          include: { _count },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });
  }

  async findByName(name: string) {
    return prisma.category.findFirst({
      where: { name },
    });
  }

  async findAll(includeInactive: boolean = false) {
    return prisma.category.findMany({
      where: includeInactive ? {} : { isActive: true },
      include: {
        parent: { include: { _count } },
        _count,
        children: {
          where: { isActive: true },
          include: { _count },
          orderBy: { displayOrder: 'asc' },
        },
      },
      orderBy: { displayOrder: 'asc' },
    });
  }

  async create(data: CreateCategoryData) {
    return prisma.category.create({
      data: {
        name: data.name,
        slug: data.slug,
        description: data.description,
        imageUrl: data.imageUrl,
        parentId: data.parentId,
        isActive: data.isActive ?? true,
        displayOrder: data.displayOrder ?? 0,
      },
      include: { _count },
    });
  }

  async update(id: string, data: UpdateCategoryData) {
    return prisma.category.update({
      where: { id },
      data,
      include: { _count },
    });
  }

  async delete(id: string) {
    return prisma.category.delete({
      where: { id },
    });
  }

  async hasProducts(id: string) {
    const count = await prisma.product.count({
      where: { categoryId: id },
    });
    return count > 0;
  }
}

export const categoryRepository = new CategoryRepository();
