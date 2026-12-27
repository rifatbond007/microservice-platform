import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { sellerApi, getErrorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth-store';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Store, AlertCircle, ArrowRight } from 'lucide-react';

export function BecomeSellerPage() {
  const { user, checkAuth } = useAuthStore();
  const status = user?.sellerStatus ?? 'NONE';
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // An admin may have decided since the profile was last loaded.
  useEffect(() => { checkAuth(); }, [checkAuth]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await sellerApi.becomeSeller();
      await checkAuth();
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to submit seller application'));
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'APPROVED') return <Navigate to="/seller" replace />;

  return (
    <div className="container mx-auto flex items-center justify-center min-h-[calc(100vh-200px)] px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 100, damping: 16 }}
        className="w-full max-w-lg"
      >
        <Card className="rounded-xl shadow-sm border-t-4 border-t-primary">
          <CardHeader className="pb-4">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 200, damping: 12, delay: 0.1 }}
              className="h-14 w-14 rounded-2xl bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center mb-3"
            >
              <Store className="h-7 w-7 text-primary" />
            </motion.div>
            <CardTitle className="text-2xl">Become a Seller</CardTitle>
            <CardDescription className="text-base">
              {status === 'PENDING'
                ? 'Your application is waiting for review. You will be able to list products once an admin approves it.'
                : status === 'REJECTED'
                  ? 'Your last application was not approved. You can apply again.'
                  : 'Apply to list and sell your products. An admin reviews every application.'}
            </CardDescription>
          </CardHeader>
          <Separator />
          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-5 pt-6">
              <AnimatePresence>
                {error && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="flex items-center gap-2 text-destructive p-4 rounded-xl bg-destructive/10 border border-destructive/20 overflow-hidden"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span className="text-sm">{error}</span>
                  </motion.div>
                )}
              </AnimatePresence>

            </CardContent>
            <CardFooter className="flex-col space-y-3 pt-2 pb-6">
              <Button
                type="submit"
                className="w-full h-12 rounded-xl shadow-sm text-base"
                disabled={submitting || status === 'PENDING'}
              >
                {submitting ? (
                  <>
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-background border-r-transparent mr-2" />
                    Submitting...
                  </>
                ) : (
                  <>
                    {status === 'PENDING' ? 'Application pending' : 'Submit Application'}
                    <ArrowRight className="h-4 w-4 ml-2" />
                  </>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>
      </motion.div>
    </div>
  );
}
