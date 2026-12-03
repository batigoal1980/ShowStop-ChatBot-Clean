# Programmatic Checkout Guide

## Overview

Programmatic checkout uses the Stripe Checkout API to create checkout sessions dynamically. This provides better user experience and more reliable payment linking.

## Benefits

1. **Email Pre-filling**: User's ShowStop account email is automatically pre-filled
2. **Reliable Linking**: User ID stored in metadata ensures webhook can always link payment
3. **Customizable**: Full control over checkout session parameters
4. **Better UX**: Seamless redirect back to your app after payment

## How It Works

### Backend API Endpoint

The endpoint `/api/payment/create-checkout` is already implemented in `server/routes/payment.js`:

```javascript
// Creates a Stripe Checkout Session with:
// - customer_email: user.email (pre-fills email)
// - metadata.user_id: user.id (for webhook linking)
// - client_reference_id: user.id (backup linking method)
```

### Frontend Implementation

Here's how to use it in your React components:

```javascript
import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Loader2, CreditCard } from 'lucide-react';
import toast from 'react-hot-toast';

const PaymentButton = () => {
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
        credentials: 'include' // Important: sends session cookie
      });

      const result = await response.json();
      if (result.success && result.url) {
        // Redirect to Stripe Checkout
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
      className="w-full px-6 py-4 bg-cyan-500 hover:bg-cyan-400 disabled:bg-zinc-700 disabled:text-zinc-500 text-white font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
    >
      {creatingCheckout ? (
        <>
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading...</span>
        </>
      ) : (
        <>
          <CreditCard className="h-5 w-5" />
          <span>Subscribe Now - $29/month</span>
        </>
      )}
    </button>
  );
};
```

## Webhook Linking

The webhook tries multiple methods to link payments (in order):

1. **Metadata user_id** ✅ (Most reliable - only available with programmatic checkout)
2. **Client reference ID** ✅ (Backup - only available with programmatic checkout)
3. **Email matching** (Works if emails match)
4. **Stripe Customer ID** (Works if previously linked)

With programmatic checkout, methods 1 and 2 are available, making linking much more reliable.

## Comparison: Buy Button vs Programmatic Checkout

| Feature | Buy Button | Programmatic Checkout |
|--------|------------|----------------------|
| Email Pre-fill | ❌ No | ✅ Yes |
| Metadata Linking | ❌ No | ✅ Yes |
| Customization | ❌ Limited | ✅ Full control |
| Setup Complexity | ✅ Simple | ⚠️ Requires API call |
| Reliability | ⚠️ Email/Customer ID only | ✅ Multiple linking methods |

## Switching to Programmatic Checkout

To switch from Buy Button to Programmatic Checkout:

1. Remove the `<stripe-buy-button>` component
2. Remove the script loader for buy-button.js
3. Add the button with `handleSubscribe` function (see example above)
4. Add `creatingCheckout` state variable

The backend endpoint is already set up and ready to use!

