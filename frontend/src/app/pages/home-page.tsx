import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight, Truck, ShieldCheck, Sparkles, ShoppingBag,
  Star, ChevronRight,
} from 'lucide-react';
import { productApi, brandApi } from '@/lib/api';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';

interface BrandResponse {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  isActive: boolean;
}

interface Product {
  id: string;
  name: string;
  basePrice: number;
  compareAtPrice: number | null;
  images: string[];
  slug: string;
  averageRating: number;
  reviewCount: number;
  totalSold: number;
  isFeatured: boolean;
  category: { id: string; name: string; slug: string } | null;
  brand: { id: string; name: string; slug: string } | null;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  children: Category[];
  productCount?: number;
}

const features = [
  { icon: Truck, title: 'Free Shipping', desc: 'On standard delivery' },
  { icon: ShieldCheck, title: 'Secure Payment', desc: '100% secure checkout' },
  { icon: Sparkles, title: 'Premium Quality', desc: 'Curated products' },
  { icon: ShoppingBag, title: 'Easy Returns', desc: '30-day return policy' },
];

function ProductCard({ product }: { product: Product }) {
  const navigate = useNavigate();

  const images: string[] = Array.isArray(product.images) ? product.images : [];
  const priceNum = product.basePrice;
  const compareNum = product.compareAtPrice;
  const discount = compareNum ? Math.round((1 - priceNum / compareNum) * 100) : 0;

  return (
    <Card className="group overflow-hidden">
      <Link to={`/products/${product.id}`}>
        <div className="aspect-square bg-muted overflow-hidden relative">
          {images[0] ? (
            <img
              loading="lazy"
              src={images[0]}
              alt={product.name}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs font-bold uppercase tracking-wider">
              No Image
            </div>
          )}
          {discount > 0 && (
            <Badge className="absolute top-3 left-3">-{discount}%</Badge>
          )}
          {product.totalSold > 50 && (
            <Badge variant="outline" className="absolute top-3 right-3 bg-background">
              Bestseller
            </Badge>
          )}
        </div>
      </Link>
      <CardContent className="p-4 pb-5">
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground uppercase tracking-wider mb-1">
          {product.brand && <span>{product.brand.name}</span>}
          {product.brand && product.category && <span>·</span>}
          {product.category && <span>{product.category.name}</span>}
        </div>
        <Link to={`/products/${product.id}`}>
          <h3 className="text-sm font-bold text-foreground truncate uppercase tracking-wider">
            {product.name}
          </h3>
        </Link>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-base font-bold text-foreground">${priceNum.toFixed(2)}</span>
          {compareNum && (
            <span className="text-xs text-muted-foreground line-through">${compareNum.toFixed(2)}</span>
          )}
        </div>
        {product.reviewCount > 0 && (
          <div className="mt-1 flex items-center gap-1">
            <Star className="h-3 w-3 fill-foreground text-foreground" />
            <span className="text-xs text-muted-foreground">
              {product.averageRating.toFixed(1)} ({product.reviewCount})
            </span>
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <Button className="flex-1 text-xs" size="sm" onClick={() => navigate(`/products/${product.id}`)}>
            Quick View
          </Button>
          <Button variant="outline" size="sm" className="text-xs" onClick={() => navigate(`/products/${product.id}`)}>
            Details <ChevronRight className="h-3 w-3 ml-0.5" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

const TABS = { popular: 'Trending', rating: 'Most loved', newest: 'Just in' };
type TabKey = keyof typeof TABS;

export function HomePage() {
  const navigate = useNavigate();
  const [featured, setFeatured] = useState<Product[]>([]);
  const [tabs, setTabs] = useState<Record<TabKey, Product[]>>({ popular: [], rating: [], newest: [] });
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<BrandResponse[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Each section loads on its own: one failing request only hides that section.
    const products = (sort: TabKey) =>
      productApi.getProducts({ limit: 4, sort }).then((r) => setTabs((t) => ({ ...t, [sort]: r.data.products })));
    Promise.allSettled([
      productApi.getFeatured({ limit: 8 }).then((r) => setFeatured(r.data.products ?? r.data)),
      productApi.getCategories().then((r) => setCategories(r.data)),
      brandApi.getBrands({ limit: 8 }).then((r) => setBrands(r.data.brands ?? r.data)),
      products('popular'),
      products('rating'),
      products('newest'),
    ]).finally(() => setLoading(false));
  }, []);

  return (
    <div className="bg-background">
      {/* ── HERO ── */}
      <section className="relative overflow-hidden">
        <div className="mx-auto max-w-7xl px-4 py-16 md:py-28">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="lg:col-span-3"
            >
              <Badge variant="outline" className="mb-6">
                Premium E-Commerce
              </Badge>
              <h1 className="text-5xl md:text-6xl lg:text-7xl xl:text-8xl font-bold text-foreground leading-[1.02] tracking-tighter">
                Discover products<br />
                <span className="text-muted-foreground">that inspire.</span>
              </h1>
              <p className="mt-6 text-lg md:text-xl text-muted-foreground leading-relaxed max-w-xl">
                Shop the latest trends with confidence. Premium products, curated
                just for you. Free standard shipping on every order.
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <Button size="lg" onClick={() => navigate('/products')}>
                  Shop Now <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
                <Button variant="outline" size="lg" onClick={() => navigate('/categories')}>
                  Browse Categories
                </Button>
                <Button variant="ghost" size="lg" onClick={() => navigate('/register')}>
                  Create account
                </Button>
                <Button variant="link" size="lg" onClick={() => navigate('/about')}>
                  About us →
                </Button>
              </div>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.8, delay: 0.2 }}
              className="lg:col-span-2 hidden lg:block"
            >
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-3">
                  <div className="aspect-[3/4] bg-muted overflow-hidden">
                    <img src="/demo/hero-1.svg" alt="" className="w-full h-full object-cover" />
                  </div>
                  <div className="aspect-square bg-muted overflow-hidden">
                    <img src="/demo/hero-2.svg" alt="" className="w-full h-full object-cover" />
                  </div>
                </div>
                <div className="space-y-3 mt-8">
                  <div className="aspect-square bg-muted overflow-hidden">
                    <img src="/demo/hero-3.svg" alt="" className="w-full h-full object-cover" />
                  </div>
                  <div className="aspect-[3/4] bg-muted overflow-hidden">
                    <img src="/demo/hero-4.svg" alt="" className="w-full h-full object-cover" />
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ── MARQUEE BRAND STRIP ── */}
      {brands.length > 0 && <section className="border-y border-border bg-muted/30 overflow-hidden">
        <div className="flex animate-marquee whitespace-nowrap py-8">
          {[...Array(2)].map((_, k) => (
            <div key={k} className="flex items-center gap-12 px-6 shrink-0">
              {brands.concat(brands).map((b, i) => (
                <span
                  key={`${k}-${i}`}
                  className="text-2xl md:text-3xl font-bold tracking-widest uppercase text-muted-foreground"
                >
                  {b.name}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>}

      {/* ── FEATURES ── */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 py-16">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-8">
            {features.map((f) => (
              <div key={f.title}>
                <f.icon className="h-6 w-6 text-foreground" />
                <p className="mt-3 text-sm font-bold text-foreground uppercase tracking-wider">{f.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CATEGORIES (4 large tiles) ── */}
      {(loading || categories.length > 0) && <section>
        <div className="mx-auto max-w-7xl px-4 py-20">
          <div className="flex items-end justify-between mb-10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                Browse By Category
              </p>
              <h2 className="mt-2 text-3xl md:text-5xl font-bold text-foreground tracking-tight">
                Find your thing
              </h2>
            </div>
            <Button variant="ghost" onClick={() => navigate('/categories')}>
              View All <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {(loading ? Array.from({ length: 4 }) : categories.slice(0, 4)).map((cat, i) => {
              const c = cat as Category;
              return (
                <Link
                  key={c?.id ?? i}
                  to={`/products?categoryId=${c?.id ?? ''}`}
                  className="group relative overflow-hidden bg-muted aspect-[3/4] flex items-end p-6"
                >
                  <div className="absolute inset-0 bg-foreground/0 group-hover:bg-foreground/80 transition-colors duration-500" />
                  <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs font-bold uppercase tracking-wider">
                    {loading ? 'Loading…' : (
                      <span className="text-9xl font-black text-muted-foreground/30">
                        {c.name.charAt(0)}
                      </span>
                    )}
                  </div>
                  <div className="relative z-10 w-full">
                    <p className="text-sm font-bold text-foreground group-hover:text-background uppercase tracking-wider transition-colors duration-500">
                      {c?.name ?? ''}
                    </p>
                    {c?.productCount !== undefined && (
                      <p className="mt-1 text-xs text-muted-foreground group-hover:text-background/70 transition-colors duration-500">
                        {c.productCount} items
                      </p>
                    )}
                    <ArrowRight className="mt-3 h-4 w-4 text-foreground group-hover:text-background transition-all duration-500 group-hover:translate-x-1" />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>}

      {/* ── FEATURED PRODUCTS — carousel ── */}
      {featured.length > 0 && <section className="border-y border-border bg-muted/30">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <div className="flex items-end justify-between mb-10">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                Curated Selection
              </p>
              <h2 className="mt-2 text-3xl md:text-5xl font-bold text-foreground tracking-tight">
                Featured
              </h2>
            </div>
            <Button variant="ghost" onClick={() => navigate('/products')}>
              View All <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>

          <div className="overflow-x-auto -mx-4 px-4">
            <div className="flex gap-4 snap-x snap-mandatory pb-4">
              {featured.slice(0, 8).map((product) => (
                <div
                  key={product.id}
                  className="min-w-[280px] max-w-[280px] snap-start"
                >
                  <ProductCard product={product} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>}

      {/* ── TRENDING / MOST LOVED tabs ── */}
      {tabs.newest.length > 0 && (
        <section>
          <Tabs defaultValue="popular" className="mx-auto max-w-7xl px-4 py-20">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                  Shop What&apos;s Hot
                </p>
                <h2 className="mt-2 text-3xl md:text-5xl font-bold text-foreground tracking-tight">
                  Trending now
                </h2>
              </div>
              <TabsList>
                {Object.entries(TABS).map(([key, label]) => <TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}
              </TabsList>
            </div>
            {(Object.keys(TABS) as TabKey[]).map((key) => (
              <TabsContent key={key} value={key} className="mt-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {tabs[key].map((p) => <ProductCard key={p.id} product={p} />)}
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </section>
      )}

      {/* ── BRANDS GRID ── */}
      {!loading && brands.length > 0 && (
        <section className="border-b border-border">
          <div className="mx-auto max-w-7xl px-4 py-20">
            <div className="text-center mb-12">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                Trusted Brands
              </p>
              <h2 className="mt-2 text-3xl md:text-5xl font-bold text-foreground tracking-tight">
                Shop by brand
              </h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {brands.slice(0, 4).map((brand) => (
                <Link
                  key={brand.id}
                  to={`/products?brandId=${brand.id}`}
                  className="group relative overflow-hidden border border-border p-8 text-center hover:border-foreground transition-colors"
                >
                  <p className="text-base font-bold text-foreground uppercase tracking-wider">
                    {brand.name}
                  </p>
                  {brand.description && (
                    <p className="mt-2 text-xs text-muted-foreground line-clamp-2">
                      {brand.description}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── CTA ── */}
      <section>
        <div className="mx-auto max-w-7xl px-4 py-24 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
            Get Started
          </p>
          <h2 className="mt-3 text-3xl md:text-5xl font-bold text-foreground tracking-tight">
            Ready to start shopping?
          </h2>
          <p className="mt-4 text-base text-muted-foreground max-w-md mx-auto">
            Create an account to save favourites, track orders and check out faster.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Button size="lg" onClick={() => navigate('/register')}>
              Create Account <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button variant="outline" size="lg" onClick={() => navigate('/products')}>
              Browse Products
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}