import { Link } from 'react-router-dom';
import { Shield, Truck, RotateCcw } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-border bg-background">
      {/* Trust strip */}
      <div className="border-b border-border bg-muted/30">
        <div className="mx-auto max-w-7xl px-4 py-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-center md:text-left">
          <div className="flex items-center gap-3 justify-center md:justify-start">
            <Truck className="h-6 w-6 text-foreground" />
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-foreground">
                Free Shipping
              </p>
              <p className="text-xs text-muted-foreground">On standard delivery</p>
            </div>
          </div>
          <div className="flex items-center gap-3 justify-center md:justify-start">
            <RotateCcw className="h-6 w-6 text-foreground" />
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-foreground">
                30-Day Returns
              </p>
              <p className="text-xs text-muted-foreground">Easy & hassle-free</p>
            </div>
          </div>
          <div className="flex items-center gap-3 justify-center md:justify-start">
            <Shield className="h-6 w-6 text-foreground" />
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-foreground">
                Secure Payment
              </p>
              <p className="text-xs text-muted-foreground">Card details are never stored</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main links */}
      <div className="mx-auto max-w-7xl px-4 py-16">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8">
          <div className="col-span-2 md:col-span-1">
            <Link
              to="/"
              className="text-lg font-bold tracking-widest text-foreground uppercase"
            >
              Market
            </Link>
            <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
              Premium products, curated with care. We partner with artisans and
              trusted brands to bring you the best.
            </p>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-4">
              Shop
            </h3>
            <ul className="space-y-2">
              {[
                { label: 'Products', path: '/products' },
                { label: 'Categories', path: '/categories' },
                { label: 'New In', path: '/products?sort=newest' },
                { label: 'Sale', path: '/products?filter=sale' },
              ].map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.path}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors uppercase tracking-wider"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-4">
              Company
            </h3>
            <ul className="space-y-2">
              {[
                { label: 'About', path: '/about' },
                { label: 'Careers', path: '/careers' },
                { label: 'Contact', path: '/contact' },
              ].map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.path}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors uppercase tracking-wider"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-4">
              Support
            </h3>
            <ul className="space-y-2">
              {[
                { label: 'Help Center', path: '/help' },
                { label: 'Shipping', path: '/shipping' },
                { label: 'Returns', path: '/returns' },
              ].map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.path}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors uppercase tracking-wider"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-widest text-foreground mb-4">
              Legal
            </h3>
            <ul className="space-y-2">
              {[
                { label: 'Privacy', path: '/privacy' },
                { label: 'Terms', path: '/terms' },
              ].map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.path}
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors uppercase tracking-wider"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wider">
            &copy; {new Date().getFullYear()} Market. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}