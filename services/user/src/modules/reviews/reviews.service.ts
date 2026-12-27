import { reviewRepository } from '../../repositories';
import { ConflictError, NotFoundError } from '@ecommerce/common';
import { config } from '../../config';
import { logger } from '../../lib/logger';
import { callService } from '../../lib/service-client';
import type { AuthUser, Caller } from '../../middleware';
import type { CreateReviewInput, UpdateReviewInput } from './reviews.validator';

export interface ReviewResponse {
  id: string;
  userId: string;
  authorName: string;
  productId: string;
  orderId: string | null;
  rating: number;
  title: string;
  content: string;
  images: string[];
  isVerifiedPurchase: boolean;
  isApproved: boolean;
  helpfulCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** What visitors see: nothing that links a review to an account or order. */
export type PublicReviewResponse = Omit<ReviewResponse, 'userId' | 'orderId'>;

export interface PaginatedReviewsResponse {
  reviews: PublicReviewResponse[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  averageRating: number;
  totalReviews: number;
}

interface OrderSummary {
  id: string;
  status: string;
  items: { productId: string }[];
}

/** "First L.". Never falls back to the email, which would publish it. */
const displayName = ({ firstName, lastName }: AuthUser): string => {
  const first = firstName?.trim();
  if (!first) return 'Customer';
  const initial = lastName?.trim().charAt(0).toUpperCase();
  return initial ? `${first} ${initial}.` : first;
};

export class ReviewsService {
  async getProductReviews(productId: string, page: number = 1, limit: number = 10): Promise<PaginatedReviewsResponse> {
    const [result, rating] = await Promise.all([
      reviewRepository.findByProductId(productId, page, limit),
      reviewRepository.getProductRating(productId),
    ]);

    return {
      reviews: result.reviews.map((review) => {
        const { userId: _userId, orderId: _orderId, ...visible } = this.formatReviewResponse(review);
        return visible;
      }),
      pagination: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
      averageRating: rating.averageRating,
      totalReviews: rating.reviewCount,
    };
  }

  async getUserReviews(userId: string): Promise<ReviewResponse[]> {
    const reviews = await reviewRepository.findByUserId(userId);
    return reviews.map(this.formatReviewResponse);
  }

  async getReviewById(id: string, viewerId?: string): Promise<ReviewResponse> {
    const review = await reviewRepository.findById(id);

    if (!review || (!review.isApproved && review.userId !== viewerId)) {
      throw new NotFoundError('Review');
    }

    return this.formatReviewResponse(review);
  }

  async createReview(user: AuthUser, caller: Caller, input: CreateReviewInput): Promise<ReviewResponse> {
    const { userId } = user;
    const { productId } = input;

    if (await reviewRepository.findByUserAndProduct(userId, productId)) {
      throw new ConflictError('You have already reviewed this product');
    }

    const orderId = await this.findDeliveredOrder(caller, productId, input.orderId);

    const review = await reviewRepository.create({
      userId,
      authorName: displayName(user),
      productId,
      orderId,
      rating: input.rating,
      title: input.title ?? '',
      content: input.content,
      images: input.images,
      isVerifiedPurchase: orderId !== undefined,
    });

    logger.info('Review created', { userId, reviewId: review.id, productId });
    await this.publishRating(productId);

    return this.formatReviewResponse(review);
  }

  async updateReview(id: string, userId: string, input: UpdateReviewInput): Promise<ReviewResponse> {
    const existing = await reviewRepository.findById(id);

    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Review');
    }

    const review = await reviewRepository.update(id, {
      rating: input.rating,
      title: input.title,
      content: input.content,
      images: input.images,
    });

    logger.info('Review updated', { userId, reviewId: id });
    await this.publishRating(existing.productId);

    return this.formatReviewResponse(review);
  }

  async deleteReview(id: string, userId: string): Promise<void> {
    const existing = await reviewRepository.findById(id);

    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Review');
    }

    await reviewRepository.delete(id);

    logger.info('Review deleted', { userId, reviewId: id });
    await this.publishRating(existing.productId);
  }

  async markHelpful(reviewId: string, userId: string): Promise<{ helpfulCount: number }> {
    const existing = await reviewRepository.findById(reviewId);

    if (!existing) {
      throw new NotFoundError('Review');
    }

    await reviewRepository.markHelpful(reviewId, userId);

    const updated = await reviewRepository.findById(reviewId);

    logger.info('Review marked helpful', { userId, reviewId });

    return { helpfulCount: updated!.helpfulCount };
  }

  async getProductRating(productId: string): Promise<{ averageRating: number; reviewCount: number }> {
    return reviewRepository.getProductRating(productId);
  }

  /**
   * Id of a delivered order of the caller that contains the product. The order
   * service decides ownership. If it cannot be reached, the review is still
   * accepted, only without the verified badge.
   */
  private async findDeliveredOrder(
    caller: Caller,
    productId: string,
    orderId?: string
  ): Promise<string | undefined> {
    const request = { baseURL: config.orderService.url, method: 'GET', ...caller };
    try {
      const orders = orderId
        ? [await callService<OrderSummary>({ ...request, path: `/api/v1/orders/${orderId}` })]
        : (
            await callService<{ orders: OrderSummary[] }>({
              ...request,
              path: '/api/v1/orders',
              query: { status: 'delivered', limit: 100 },
            })
          ).orders;
      return orders.find(
        (order) =>
          order.status === 'delivered' && order.items.some((item) => item.productId === productId)
      )?.id;
    } catch (error) {
      logger.warn('Could not verify the purchase for a review', {
        productId,
        orderId,
        error: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  /** Best effort: the next review of the product corrects a missed update. */
  private async publishRating(productId: string): Promise<void> {
    try {
      const { averageRating, reviewCount } = await reviewRepository.getProductRating(productId);
      await callService({
        baseURL: config.productService.url,
        method: 'POST',
        path: `/api/v1/products/internal/${productId}/rating`,
        body: { averageRating, reviewCount },
        internal: true,
      });
    } catch (error) {
      logger.warn('Could not update the product rating', {
        productId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private formatReviewResponse(review: any): ReviewResponse {
    return {
      id: review.id,
      userId: review.userId,
      authorName: review.authorName,
      productId: review.productId,
      orderId: review.orderId,
      rating: review.rating,
      title: review.title,
      content: review.content,
      images: review.images,
      isVerifiedPurchase: review.isVerifiedPurchase,
      isApproved: review.isApproved,
      helpfulCount: review.helpfulCount,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }
}

export const reviewsService = new ReviewsService();
