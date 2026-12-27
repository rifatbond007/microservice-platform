import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, ThumbsUp, Trash2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { productApi, userApi } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { getErrorMessage } from '@/lib/api';

interface Review {
  id: string;
  productId: string;
  productName?: string;
  rating: number;
  title?: string;
  content?: string;
  helpfulCount?: number;
  createdAt?: string;
}

export function MyReviewsPage() {
  const { toast } = useToast();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const { data } = (await userApi.getMyReviews()) as { data: Review[] };
        const ids = [...new Set(data.map((r) => r.productId))];
        const names = new Map(
          await Promise.all(
            // A product may have been removed since; the review still shows.
            ids.map((id) => productApi.getProduct(id).then((p) => [id, p.data.name] as const, () => [id, undefined] as const))
          )
        );
        if (!cancelled) setReviews(data.map((r) => ({ ...r, productName: names.get(r.productId) })));
      } catch (err) {
        toast({
          title: 'Failed to load reviews',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this review?')) return;
    setBusy(id);
    try {
      await userApi.deleteReview(id);
      setReviews((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      toast({ title: 'Could not delete the review', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <div className="mb-8">
        <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          Account
        </p>
        <h1 className="mt-1 text-4xl md:text-5xl font-bold tracking-tight text-foreground">
          My reviews
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Reviews you&apos;ve written on products.
        </p>
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-sm text-muted-foreground">Loading…</div>
          ) : reviews.length === 0 ? (
            <div className="p-12 text-center">
              <Star className="mx-auto h-10 w-10 text-muted-foreground mb-3" />
              <p className="text-sm text-muted-foreground">No reviews yet.</p>
              <Button asChild className="mt-4">
                <Link to="/orders">Review a recent order</Link>
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {reviews.map((review) => (
                <div key={review.id} className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <Link
                        to={`/products/${review.productId}`}
                        className="text-sm font-bold text-foreground hover:underline"
                      >
                        {review.productName ?? `Product ${review.productId.slice(0, 8)}`}
                      </Link>
                      <div className="mt-1 flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`h-3.5 w-3.5 ${
                              n <= review.rating
                                ? 'fill-foreground text-foreground'
                                : 'text-muted-foreground'
                            }`}
                          />
                        ))}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {review.createdAt
                            ? new Date(review.createdAt).toLocaleDateString()
                            : ''}
                        </span>
                      </div>
                      {review.title && (
                        <p className="mt-3 text-sm font-bold text-foreground">
                          {review.title}
                        </p>
                      )}
                      {review.content && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {review.content}
                        </p>
                      )}
                      <Separator className="my-3" />
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center text-xs text-muted-foreground">
                          <ThumbsUp className="mr-2 h-3.5 w-3.5" />
                          {review.helpfulCount ?? 0} found this helpful
                        </span>
                        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => handleDelete(review.id)} disabled={busy === review.id}>
                          <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}