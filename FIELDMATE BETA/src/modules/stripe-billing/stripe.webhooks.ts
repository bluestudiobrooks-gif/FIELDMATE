// ============================================================
// FIELDMATE BETA 1 — Stripe Webhook Controller
// Verifies Stripe signature and dispatches to service
// ============================================================

import { Router, Request, Response } from 'express';
import Stripe from 'stripe';
import { handleStripeWebhook } from './stripe.service';

const router = Router();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2025-02-24.acacia',
});

// ============================================================
// POST /api/v1/webhooks/stripe
// Must use raw body parser (configured in index.ts)
// ============================================================

router.post(
  '/stripe',
  async (req: Request, res: Response) => {
    const sig = req.headers['stripe-signature'] as string;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!;

    let event: Stripe.Event;

    try {
      // Verify the webhook signature using raw body
      event = stripe.webhooks.constructEvent(
        (req as any).rawBody,
        sig,
        webhookSecret
      );
    } catch (err: any) {
      console.error('[Stripe Webhook] Signature verification failed:', err.message);
      return res.status(400).json({ error: 'Invalid signature' });
    }

    try {
      await handleStripeWebhook(event);
      return res.status(200).json({ received: true });
    } catch (err) {
      console.error('[Stripe Webhook] Processing error:', err);
      return res.status(500).json({ error: 'Webhook processing failed' });
    }
  }
);

export default router;
