import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useCartStore } from '@/store/cart-store';
import { userApi, orderApi, paymentApi, getErrorMessage, type AddressInput } from '@/lib/api';
import { AddressForm, type Address } from '@/components/address-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { ShoppingCart, CreditCard, CheckCheck, ChevronRight, ArrowLeft, Package, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';

type ShippingMethod = 'standard' | 'express';

const steps = [
  { label: 'Cart Review', icon: ShoppingCart },
  { label: 'Shipping', icon: Truck },
  { label: 'Payment', icon: CreditCard },
  { label: 'Confirmation', icon: CheckCheck },
];

export function CheckoutPage() {
  const navigate = useNavigate();
  const { cartId, items, getTotal } = useCartStore();
  const [step, setStep] = useState(1);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [orderId, setOrderId] = useState('');
  // An order that exists but is not paid yet. Retrying pays it instead of
  // creating a second order.
  const pendingOrderId = useRef('');
  const [pricing, setPricing] = useState({ taxRate: 0, shipping: { standard: 0, express: 0 } });
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('standard');
  const [loadingAddresses, setLoadingAddresses] = useState(false);

  const subtotal = getTotal();
  const tax = subtotal * pricing.taxRate;
  const shipping = pricing.shipping[shippingMethod];
  const total = subtotal + tax + shipping;

  useEffect(() => {
    orderApi.getConfig().then((r) => setPricing(r.data)).catch(() => setError('Could not load tax and shipping rates'));
  }, []);

  useEffect(() => {
    if (items.length === 0 && step < 4 && !pendingOrderId.current) navigate('/cart');
  }, [items, step, navigate]);

  useEffect(() => {
    if (step === 2) {
      const fetchAddresses = async () => {
        setLoadingAddresses(true);
        try {
          const { data } = await userApi.getAddresses();
          const list: Address[] = data;
          setAddresses(list);
          if (list.length > 0) {
            setSelectedAddressId((current) => current || (list.find((a) => a.isDefault) ?? list[0]).id);
          }
        } catch { setError('Failed to load addresses'); }
        finally { setLoadingAddresses(false); }
      };
      fetchAddresses();
    }
  }, [step]);

  const handleAddAddress = async (input: AddressInput) => {
    const { data } = await userApi.addAddress(input);
    setAddresses((prev) => [...prev, data]);
    setSelectedAddressId(data.id);
    setShowAddressForm(false);
  };

  const handlePlaceOrder = async () => {
    setSubmitting(true);
    setError('');
    try {
      if (!pendingOrderId.current) {
        if (!cartId) throw new Error('Your cart could not be loaded. Please refresh and try again.');
        const { data } = await orderApi.createOrder({
          cartId,
          shippingAddressId: selectedAddressId,
          billingAddressId: selectedAddressId,
          shippingMethod,
        });
        pendingOrderId.current = data.id;
      }
      const { data: payment } = await paymentApi.processPayment({ orderId: pendingOrderId.current, paymentMethod: 'card' });
      if (payment.status === 'failed') throw new Error(payment.failureMessage || 'The payment was declined');
      setOrderId(pendingOrderId.current);
      setStep(4);
      // The order service emptied the cart; pick that up.
      useCartStore.getState().fetchCart();
    } catch (err) {
      const message = getErrorMessage(err, 'Failed to place order');
      setError(pendingOrderId.current ? `Your order is saved but not paid: ${message}. You can try again.` : message);
    } finally { setSubmitting(false); }
  };

  if (items.length === 0 && step < 4 && !pendingOrderId.current) return (
    <div className="container mx-auto px-4 py-20 text-center">
      <Package className="h-16 w-16 mx-auto text-muted-foreground mb-6" />
      <h1 className="text-3xl font-bold mb-3">Nothing to checkout</h1>
      <p className="text-muted-foreground mb-8">Your cart is empty. Add some items first!</p>
      <Button onClick={() => navigate('/products')} className="rounded-full px-8">Continue Shopping</Button>
    </div>
  );

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-8">Checkout</h1>

      {/* Progress Steps */}
      <div className="flex items-center justify-center gap-0 mb-10">
        {steps.map((s, i) => {
          const stepNum = i + 1;
          const isActive = step === stepNum;
          const isCompleted = step > stepNum;
          return (
            <div key={i} className="flex items-center">
              <div className="flex items-center gap-2">
                <motion.div
                  animate={{ scale: isActive ? 1.1 : 1 }}
                  className={cn(
                    'w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium transition-all',
                    isCompleted ? 'bg-primary text-primary-foreground' : isActive ? 'bg-primary text-primary-foreground ring-4 ring-primary/20' : 'bg-muted text-muted-foreground'
                  )}
                >
                  {isCompleted ? <CheckCheck className="h-5 w-5" /> : <s.icon className="h-5 w-5" />}
                </motion.div>
                <span className={cn('text-sm hidden sm:inline font-medium', isActive ? 'text-foreground' : 'text-muted-foreground')}>{s.label}</span>
              </div>
              {i < steps.length - 1 && (
                <motion.div
                  animate={{ backgroundColor: step > stepNum ? 'hsl(var(--primary))' : 'hsl(var(--border))' }}
                  className="w-12 md:w-20 h-0.5 mx-2 rounded"
                />
              )}
            </div>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="text-sm text-destructive mb-4 p-4 bg-destructive/10 rounded-xl border border-destructive/20"
          >
            {error}
          </motion.div>
        )}

        {step === 1 && (
          <motion.div key="step1" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Review Cart Items</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {items.map((item, i) => (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="flex items-center gap-4"
                  >
                    <div className="w-16 h-16 bg-muted rounded-xl overflow-hidden flex-shrink-0">
                      {item.productImage ? (
                        <img src={item.productImage} alt={item.productName} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs">img</div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{item.productName || 'Product'}</p>
                      <p className="text-sm text-muted-foreground">Qty: {item.quantity} × ${item.unitPrice.toFixed(2)}</p>
                    </div>
                    <p className="font-semibold">${item.totalPrice.toFixed(2)}</p>
                  </motion.div>
                ))}
              </CardContent>
            </Card>
            <div className="flex justify-between items-center">
              <Button variant="ghost" className="gap-2" onClick={() => navigate('/cart')}><ArrowLeft className="h-4 w-4" /> Back to Cart</Button>
              <div className="flex items-center gap-4">
                <span className="text-lg font-semibold">Subtotal: <span className="text-primary">${getTotal().toFixed(2)}</span></span>
                <Button onClick={() => setStep(2)} className="rounded-full px-6 gap-2">
                  Continue <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div key="step2" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Shipping Address</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {loadingAddresses ? (
                  <div className="text-center py-8 text-muted-foreground">Loading addresses...</div>
                ) : (
                  <>
                    <div className="grid gap-3">
                      {addresses.map(addr => (
                        <label key={addr.id} className={cn(
                          'flex items-start gap-4 p-4 border-2 rounded-xl cursor-pointer transition-all hover:border-muted-foreground/30',
                          selectedAddressId === addr.id ? 'border-primary bg-primary/5' : 'border-muted/20'
                        )}>
                          <input type="radio" name="address" value={addr.id} checked={selectedAddressId === addr.id} onChange={() => setSelectedAddressId(addr.id)} className="mt-1 accent-primary" />
                          <div>
                            <p className="font-medium">{addr.firstName} {addr.lastName}, {addr.addressLine1}</p>
                            <p className="text-sm text-muted-foreground">{addr.city}, {addr.state} {addr.postalCode}</p>
                            <p className="text-sm text-muted-foreground">{addr.country}</p>
                          </div>
                        </label>
                      ))}
                    </div>
                    {addresses.length === 0 && <p className="text-center text-muted-foreground py-4">No addresses yet. Add one below.</p>}
                  </>
                )}
                {showAddressForm ? (
                  <div className="border-t pt-4">
                    <AddressForm onSubmit={handleAddAddress} onCancel={() => setShowAddressForm(false)} />
                  </div>
                ) : (
                  <Button variant="outline" onClick={() => setShowAddressForm(true)} className="rounded-full">+ Add New Address</Button>
                )}
              </CardContent>
            </Card>
            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep(1)} className="rounded-full gap-2"><ArrowLeft className="h-4 w-4" /> Back</Button>
              <Button onClick={() => setStep(3)} disabled={!selectedAddressId} className="rounded-full px-6 gap-2">
                Continue <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div key="step3" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Delivery and payment</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {(['standard', 'express'] as const).map(method => (
                  <label key={method} className={cn(
                    'flex items-center gap-4 p-4 border-2 rounded-xl cursor-pointer transition-all',
                    shippingMethod === method ? 'border-primary bg-primary/5' : 'border-muted/20 hover:border-muted-foreground/30'
                  )}>
                    <input type="radio" name="shipping" value={method} checked={shippingMethod === method} onChange={() => setShippingMethod(method)} className="accent-primary" />
                    <Truck className="h-5 w-5 text-muted-foreground" />
                    <span className="font-medium flex-1 capitalize">{method} delivery</span>
                    <span>{pricing.shipping[method] ? `$${pricing.shipping[method].toFixed(2)}` : 'Free'}</span>
                  </label>
                ))}
                <p className="flex items-center gap-2 text-sm text-muted-foreground pt-2">
                  <CreditCard className="h-4 w-4" /> Demo payment: no card is charged.
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Order Summary</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="flex justify-between"><span className="text-muted-foreground">Items ({items.length})</span><span>${subtotal.toFixed(2)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Tax</span><span>${tax.toFixed(2)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Shipping</span><span>{shipping ? `$${shipping.toFixed(2)}` : 'Free'}</span></div>
                <Separator />
                <div className="flex justify-between text-lg"><span className="font-semibold">Total</span><span className="font-bold text-primary">${total.toFixed(2)}</span></div>
              </CardContent>
            </Card>
            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep(2)} disabled={submitting || !!pendingOrderId.current} className="rounded-full gap-2"><ArrowLeft className="h-4 w-4" /> Back</Button>
              <Button onClick={handlePlaceOrder} disabled={submitting} className="rounded-full px-8 gap-2">
                {submitting ? (
                  <>Processing...</>
                ) : (
                  <>Place Order · ${total.toFixed(2)}</>
                )}
              </Button>
            </div>
          </motion.div>
        )}

        {step === 4 && orderId && (
          <motion.div
            key="step4"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-w-md mx-auto text-center"
          >
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 200, delay: 0.1 }}
              className="h-20 w-20 rounded-full bg-success/10 flex items-center justify-center mx-auto mb-6"
            >
              <CheckCheck className="h-10 w-10 text-success" />
            </motion.div>
            <h2 className="text-2xl font-bold mb-2">Order Placed!</h2>
            <p className="text-muted-foreground mb-4">Thank you for your purchase. Your order has been confirmed.</p>
            <Badge variant="secondary" className="mb-6 text-sm px-4 py-1.5">
              Order #{orderId.slice(0, 8)}
            </Badge>
            <div className="flex gap-3 justify-center">
              <Button onClick={() => navigate(`/orders/${orderId}`)} className="rounded-full">View Order</Button>
              <Button variant="outline" onClick={() => navigate('/products')} className="rounded-full">Continue Shopping</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
