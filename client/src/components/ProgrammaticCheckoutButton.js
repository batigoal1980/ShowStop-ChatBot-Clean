import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Loader2, CreditCard } from 'lucide-react';
import toast from 'react-hot-toast';

/**
 * Programmatic Checkout Button Component
 * 
 * This component uses the /api/payment/create-checkout endpoint to:
 * - Pre-fill user's ShowStop account email
 * - Include user metadata for reliable webhook linking
 * - Redirect to Stripe Checkout
 * 
 * Benefits over Buy Button:
 * - Email automatically pre-filled
 * - More reliable payment linking via metadata
 * - Better user experience
 */
const ProgrammaticCheckoutButton = ({ className = "", buttonText = "Subscribe Now - $29/month" }) => {
  const { user } = useAuth();
  const [creatingCheckout, setCreatingCheckout] = useState(false);

  const handleSubscribe = async () => {
    if (!user) {
      toast.error('Please log in to subscribe');
      return;
    }

    setCreatingCheckout(true);
    try {
      const response = await fetch('/api/payment/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include' // Important: sends session cookie for authentication
      });

      const result = await response.json();
      if (result.success && result.url) {
        // Redirect to Stripe Checkout
        // The checkout session includes:
        // - customer_email: user.email (pre-filled)
        // - metadata.user_id: user.id (for webhook linking)
        // - client_reference_id: user.id (backup linking)
        window.location.href = result.url;
      } else {
        toast.error(result.error || 'Failed to create checkout session');
        setCreatingCheckout(false);
      }
    } catch (error) {
      console.error('Error creating checkout:', error);
      toast.error('Failed to create checkout session');
      setCreatingCheckout(false);
    }
  };

  return (
    <button
      onClick={handleSubscribe}
      disabled={creatingCheckout || !user}
      className={className || "w-full px-6 py-4 bg-cyan-500 hover:bg-cyan-400 disabled:bg-zinc-700 disabled:text-zinc-500 text-white font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"}
    >
      {creatingCheckout ? (
        <>
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading...</span>
        </>
      ) : (
        <>
          <CreditCard className="h-5 w-5" />
          <span>{buttonText}</span>
        </>
      )}
    </button>
  );
};

export default ProgrammaticCheckoutButton;

