import { describe, it, expect, beforeEach, jest } from '@jest/globals';

jest.mock('../src/repositories/profile.repository', () => ({
  profileRepository: {
    findByUserId: jest.fn(),
    getOrCreate: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../src/repositories/address.repository', () => ({
  addressRepository: {
    findByUserId: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../src/repositories/wishlist.repository', () => ({
  wishlistRepository: {
    findByUserId: jest.fn(),
    findById: jest.fn(),
    findItem: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    addItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

jest.mock('../src/repositories/review.repository', () => ({
  reviewRepository: {
    findById: jest.fn(),
    findByProductId: jest.fn(),
    findByUserAndProduct: jest.fn(),
    getProductRating: jest.fn(),
    findByUserId: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../src/lib/service-client', () => ({ callService: jest.fn() }));

describe('UserService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Profiles', () => {
    it('should get user profile successfully', async () => {
      const { profilesService } = await import('../src/modules/profiles/profiles.service');
      const { profileRepository } = await import('../src/repositories/profile.repository');
      
      (profileRepository.getOrCreate as jest.Mock).mockResolvedValue({
        userId: 'user-id',
        dateOfBirth: new Date('1990-01-01'),
        gender: 'male',
        language: 'en',
        timezone: 'UTC',
        currency: 'USD',
        bio: 'Test bio',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await profilesService.getProfile('user-id');

      expect(result.userId).toBe('user-id');
      expect(profileRepository.getOrCreate).toHaveBeenCalledWith('user-id');
    });

    it('keeps the date of birth when an update does not mention it', async () => {
      const { profilesService } = await import('../src/modules/profiles/profiles.service');
      const { profileRepository } = await import('../src/repositories/profile.repository');
      (profileRepository.update as jest.Mock).mockResolvedValue({ userId: 'user-id' });

      await profilesService.updateProfile('user-id', { bio: 'hi' });
      await profilesService.updateProfile('user-id', { dateOfBirth: null });

      const dates = (profileRepository.update as jest.Mock).mock.calls.map(([, data]: any) => data.dateOfBirth);
      expect(dates).toEqual([undefined, null]);
    });

    it('should create profile successfully', async () => {
      const { profilesService } = await import('../src/modules/profiles/profiles.service');
      const { profileRepository } = await import('../src/repositories/profile.repository');
      
      (profileRepository.findByUserId as jest.Mock).mockResolvedValue(null);
      (profileRepository.create as jest.Mock).mockResolvedValue({
        userId: 'user-id',
        dateOfBirth: new Date('1990-01-01'),
        gender: 'male',
        language: 'en',
        timezone: 'UTC',
        currency: 'USD',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await profilesService.createProfile('user-id', {
        dateOfBirth: '1990-01-01',
        gender: 'male',
        language: 'en',
        timezone: 'UTC',
        currency: 'USD',
      });

      expect(result.userId).toBe('user-id');
      expect(profileRepository.create).toHaveBeenCalled();
    });

    it('should throw ConflictError if profile already exists', async () => {
      const { profilesService } = await import('../src/modules/profiles/profiles.service');
      const { profileRepository } = await import('../src/repositories/profile.repository');
      
      (profileRepository.findByUserId as jest.Mock).mockResolvedValue({
        userId: 'user-id',
        dateOfBirth: new Date('1990-01-01'),
      });

      await expect(profilesService.createProfile('user-id', {})).rejects.toThrow('Profile already exists');
    });
  });

  describe('Addresses', () => {
    it('should get user addresses successfully', async () => {
      const { addressesService } = await import('../src/modules/addresses/addresses.service');
      const { addressRepository } = await import('../src/repositories/address.repository');
      
      (addressRepository.findByUserId as jest.Mock).mockResolvedValue([
        { id: 'address-1', userId: 'user-id', type: 'shipping' },
        { id: 'address-2', userId: 'user-id', type: 'billing' },
      ]);

      const result = await addressesService.getAddresses('user-id');

      expect(result).toHaveLength(2);
      expect(addressRepository.findByUserId).toHaveBeenCalledWith('user-id');
    });

    it('should create address successfully', async () => {
      const { addressesService } = await import('../src/modules/addresses/addresses.service');
      const { addressRepository } = await import('../src/repositories/address.repository');
      
      (addressRepository.create as jest.Mock).mockResolvedValue({
        id: 'address-1',
        userId: 'user-id',
        type: 'shipping',
        firstName: 'John',
        lastName: 'Doe',
      });

      const result = await addressesService.createAddress('user-id', {
        type: 'shipping',
        firstName: 'John',
        lastName: 'Doe',
        addressLine1: '123 Main St',
        city: 'New York',
        state: 'NY',
        postalCode: '10001',
        country: 'US',
      });

      expect(result.id).toBe('address-1');
      expect(addressRepository.create).toHaveBeenCalled();
    });

    it('should update address successfully', async () => {
      const { addressesService } = await import('../src/modules/addresses/addresses.service');
      const { addressRepository } = await import('../src/repositories/address.repository');
      
      (addressRepository.findById as jest.Mock).mockResolvedValue({
        id: 'address-1',
        userId: 'user-id',
      });
      (addressRepository.update as jest.Mock).mockResolvedValue({
        id: 'address-1',
        userId: 'user-id',
        firstName: 'Jane',
      });

      const result = await addressesService.updateAddress('address-1', 'user-id', {
        firstName: 'Jane',
      });

      expect(result.firstName).toBe('Jane');
    });

    it('should throw NotFoundError if address not found', async () => {
      const { addressesService } = await import('../src/modules/addresses/addresses.service');
      const { addressRepository } = await import('../src/repositories/address.repository');
      
      (addressRepository.findById as jest.Mock).mockResolvedValue(null);

      await expect(
        addressesService.updateAddress('address-1', 'user-id', { firstName: 'Jane' })
      ).rejects.toThrow('Address not found');
    });

    it('should delete address successfully', async () => {
      const { addressesService } = await import('../src/modules/addresses/addresses.service');
      const { addressRepository } = await import('../src/repositories/address.repository');
      
      (addressRepository.findById as jest.Mock).mockResolvedValue({
        id: 'address-1',
        userId: 'user-id',
      });
      (addressRepository.delete as jest.Mock).mockResolvedValue(undefined);

      await expect(addressesService.deleteAddress('address-1', 'user-id')).resolves.not.toThrow();
    });
  });

  describe('Wishlists', () => {
    it('should get user wishlists successfully', async () => {
      const { wishlistsService } = await import('../src/modules/wishlists/wishlists.service');
      const { wishlistRepository } = await import('../src/repositories/wishlist.repository');
      
      (wishlistRepository.findByUserId as jest.Mock).mockResolvedValue([
        { id: 'wishlist-1', userId: 'user-id', name: 'My Wishlist', items: [{ id: 'item-1', productId: 'p1' }] },
      ]);

      const result = await wishlistsService.getWishlists('user-id');

      expect(result[0].items[0].productId).toBe('p1');
    });

    it('should create wishlist successfully', async () => {
      const { wishlistsService } = await import('../src/modules/wishlists/wishlists.service');
      const { wishlistRepository } = await import('../src/repositories/wishlist.repository');
      
      (wishlistRepository.create as jest.Mock).mockResolvedValue({
        id: 'wishlist-1',
        userId: 'user-id',
        name: 'Birthday Gifts',
        items: [],
      });

      const result = await wishlistsService.createWishlist('user-id', {
        name: 'Birthday Gifts',
      });

      expect(result.name).toBe('Birthday Gifts');
    });

    it('should add item to wishlist successfully', async () => {
      const { wishlistsService } = await import('../src/modules/wishlists/wishlists.service');
      const { wishlistRepository } = await import('../src/repositories/wishlist.repository');
      
      (wishlistRepository.findById as jest.Mock).mockResolvedValue({
        id: 'wishlist-1',
        userId: 'user-id',
        items: [],
      });
      (wishlistRepository.findItem as jest.Mock).mockResolvedValue(null);
      (wishlistRepository.addItem as jest.Mock).mockResolvedValue({
        id: 'item-1',
        wishlistId: 'wishlist-1',
        productId: 'product-1',
      });

      const result = await wishlistsService.addItem('wishlist-1', 'user-id', {
        productId: 'product-1',
      });

      expect(result.productId).toBe('product-1');
    });

    it('should remove item from wishlist successfully', async () => {
      const { wishlistsService } = await import('../src/modules/wishlists/wishlists.service');
      const { wishlistRepository } = await import('../src/repositories/wishlist.repository');
      
      (wishlistRepository.findById as jest.Mock).mockResolvedValue({
        id: 'wishlist-1',
        userId: 'user-id',
        items: [],
      });
      (wishlistRepository.removeItem as jest.Mock).mockResolvedValue(undefined);

      await expect(
        wishlistsService.removeItem('wishlist-1', 'product-1', 'user-id')
      ).resolves.not.toThrow();
    });
  });

  describe('Reviews', () => {
    const user = { userId: 'user-id', email: 'jane@x.test', role: 'user', sellerStatus: 'NONE', firstName: 'Jane', lastName: 'doe' } as any;
    const caller = { authorization: 'Bearer t' };
    const input = { productId: 'product-1', rating: 5, content: 'Awesome product' };

    const setup = async (orders: unknown) => {
      const { reviewsService } = await import('../src/modules/reviews/reviews.service');
      const { reviewRepository } = await import('../src/repositories/review.repository');
      const { callService } = await import('../src/lib/service-client');
      (reviewRepository.create as jest.Mock).mockImplementation(async (data: any) => ({ id: 'review-1', ...data }));
      (reviewRepository.findByUserAndProduct as jest.Mock).mockResolvedValue(null as never);
      (reviewRepository.getProductRating as jest.Mock).mockResolvedValue({ averageRating: 4.5, reviewCount: 2 } as never);
      (callService as jest.Mock).mockImplementation(async (call: any) => {
        if (call.internal) return undefined;
        if (orders instanceof Error) throw orders;
        return orders;
      });
      return { reviewsService, reviewRepository, callService: callService as jest.Mock };
    };

    it('returns reviews with pagination and the rating of the product', async () => {
      const { reviewsService, reviewRepository } = await setup({});
      (reviewRepository.findByProductId as jest.Mock).mockResolvedValue({
        reviews: [{ id: 'review-1', productId: 'product-1', rating: 5, authorName: 'Jane D.' }], total: 2,
      } as never);

      const result = await reviewsService.getProductReviews('product-1', 1, 1);

      expect(result).toMatchObject({
        reviews: [{ rating: 5, authorName: 'Jane D.' }],
        pagination: { page: 1, limit: 1, total: 2, totalPages: 2 },
        averageRating: 4.5,
        totalReviews: 2,
      });
    });

    it('verifies a purchase through a delivered order and updates the product rating', async () => {
      const { reviewsService, callService } = await setup({
        orders: [
          { id: 'o1', status: 'delivered', items: [{ productId: 'other' }] },
          { id: 'o2', status: 'delivered', items: [{ productId: 'product-1' }] },
        ],
      });

      const review = await reviewsService.createReview(user, caller, input as any);

      expect(review).toMatchObject({ isVerifiedPurchase: true, orderId: 'o2', authorName: 'Jane D.', title: '' });
      expect(callService).toHaveBeenCalledWith(expect.objectContaining({
        method: 'POST',
        path: '/api/v1/products/internal/product-1/rating',
        body: { averageRating: 4.5, reviewCount: 2 },
        internal: true,
      }));
    });

    it.each([
      ['an undelivered order', { id: 'o1', status: 'shipped', items: [{ productId: 'product-1' }] }],
      ['an order without the product', { id: 'o1', status: 'delivered', items: [] }],
      ['an order of someone else', new Error('Order not found')],
    ])('does not verify a purchase from %s', async (_name, order) => {
      const { reviewsService } = await setup(order);
      const review = await reviewsService.createReview(user, caller, { ...input, orderId: 'o1' } as any);
      expect(review.isVerifiedPurchase).toBe(false);
      expect(review.orderId).toBeUndefined();
    });

    it('allows one review per product', async () => {
      const { reviewsService, reviewRepository } = await setup({});
      (reviewRepository.findByUserAndProduct as jest.Mock).mockResolvedValue({ id: 'r' } as never);
      await expect(reviewsService.createReview(user, caller, input as any)).rejects.toMatchObject({ statusCode: 409 });
    });

    it('never uses the email as the author name', async () => {
      const { reviewsService } = await setup({ orders: [] });
      const review = await reviewsService.createReview({ ...user, firstName: undefined, lastName: undefined }, caller, input as any);
      expect(review.authorName).toBe('Customer');
    });
  });
});
