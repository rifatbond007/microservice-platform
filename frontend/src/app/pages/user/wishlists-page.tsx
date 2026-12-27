import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { userApi, productApi, getErrorMessage } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Heart, ShoppingBag, Trash2 } from 'lucide-react';

interface WishlistItemData {
  id: string;
  productId: string;
  variantId: string | null;
  notes: string | null;
  priority: number;
  addedAt: string;
}

interface ProductData {
  id: string;
  name: string;
  basePrice: number;
  images: string[];
  slug: string;
}

interface Wishlist {
  id: string;
  name: string;
  items: WishlistItemData[];
}

export function WishlistsPage() {
  const { toast } = useToast();
  const [lists, setLists] = useState<Wishlist[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [products, setProducts] = useState<Map<string, ProductData>>(new Map());
  const [loading, setLoading] = useState(true);

  const current = lists.find((l) => l.id === selected) ?? lists[0];
  const items = current?.items ?? [];

  const fail = (e: unknown) => toast({ title: 'Something went wrong', description: getErrorMessage(e), variant: 'destructive' });

  const load = async () => {
    try {
      const { data } = (await userApi.getWishlists()) as { data: Wishlist[] };
      const ids = [...new Set(data.flatMap((l) => (l.items ?? []).map((i) => i.productId)))];
      const found = await Promise.all(ids.map((id) => productApi.getProduct(id).then((r) => r.data as ProductData, () => null)));
      setProducts(new Map(found.filter((p) => p !== null).map((p) => [p.id, p])));
      setLists(data);
    } catch (e) { fail(e); }
    setLoading(false);
  };

  // Load once on mount
  useEffect(() => { load(); }, []);

  const handleCreate = async () => {
    const name = window.prompt('Name your wishlist')?.trim();
    if (!name) return;
    try {
      const { data } = await userApi.createWishlist(name);
      setLists((prev) => [...prev, { ...data, items: data.items ?? [] }]);
      setSelected(data.id);
    } catch (e) { fail(e); }
  };

  const handleDeleteList = async () => {
    if (!current || !window.confirm(`Delete "${current.name}"?`)) return;
    try {
      await userApi.deleteWishlist(current.id);
      setLists((prev) => prev.filter((l) => l.id !== current.id));
      setSelected(null);
    } catch (e) { fail(e); }
  };

  const handleRemove = async (productId: string) => {
    if (!current) return;
    try {
      await userApi.removeWishlistItem(current.id, productId);
      setLists((prev) => prev.map((l) => (l.id === current.id ? { ...l, items: l.items.filter((i) => i.productId !== productId) } : l)));
    } catch (e) { fail(e); }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12">
        <div className="border border-border bg-background p-8 text-center">
          <p className="text-xs text-muted-foreground uppercase tracking-wider">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <div className="border border-border bg-background">
        <div className="px-8 py-12 border-b border-border">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
            Saved Items
          </p>
          <h1 className="mt-3 text-2xl md:text-3xl font-bold text-foreground">
            {current?.name ?? 'My Wishlist'}
          </h1>
          <div className="mt-4 flex flex-wrap gap-2">
            {lists.length > 1 && lists.map((l) => (
              <Button key={l.id} size="sm" variant={l.id === current?.id ? 'default' : 'outline'} onClick={() => setSelected(l.id)}>{l.name}</Button>
            ))}
            <Button size="sm" variant="outline" onClick={handleCreate}>New wishlist</Button>
            {current && <Button size="sm" variant="ghost" onClick={handleDeleteList}>Delete wishlist</Button>}
          </div>
        </div>

        {items.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<Heart className="h-12 w-12" />}
              title="Your wishlist is empty"
              description="Save your favorite items and come back to them anytime."
              action={
                <Link to="/products">
                  <Button size="sm" className="rounded-full">
                    <ShoppingBag className="h-3 w-3 mr-1" /> Browse Products
                  </Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="px-8 py-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {items.map(item => {
                const product = products.get(item.productId);
                return (
                  <Card key={item.id} className="group">
                    <Link to={`/products/${item.productId}`}>
                      <div className="aspect-square bg-muted overflow-hidden">
                        {product?.images?.[0] ? (
                          <img src={product.images[0]} alt={product.name} className="w-full h-full object-cover group-hover:opacity-90 transition-opacity duration-300" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs font-bold uppercase tracking-wider">
                            No Image
                          </div>
                        )}
                      </div>
                    </Link>
                    <CardContent className="p-4">
                      <Link to={`/products/${item.productId}`}>
                        <h3 className="text-sm font-bold text-foreground truncate uppercase tracking-wider">
                          {product?.name || 'Product'}
                        </h3>
                      </Link>
                      {product && (
                        <p className="mt-2 text-base font-bold text-foreground">
                          ${product.basePrice.toFixed(2)}
                        </p>
                      )}
                      <div className="mt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full text-xs"
                          onClick={() => handleRemove(item.productId)}
                        >
                          <Trash2 className="h-3 w-3 mr-1" /> Remove
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        <div className="px-8 py-4 bg-muted border-t border-border text-center">
          <p className="text-xs text-muted-foreground uppercase tracking-wider">
            Market — My Wishlist
          </p>
        </div>
      </div>
    </div>
  );
}
