// ============================================================
// FIELDMATE BETA 1 — Stripe Billing Service
// Super Admin manages Owner subscriptions
// ============================================================

import Stripe from 'stripe';
import { PrismaClient, SubscriptionStatus } from '@prisma/client';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2025-02-24.acacia',
});

const prisma = new PrismaClient();

// ============================================================
// FLOW 1: Create a Stripe Customer for a new Owner
// Called when Super Admin onboards a new construction company
// ============================================================

export async function createOwnerCustomer(ownerId: string): Promise<string> {
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: ownerId },
  });

  const customer = await stripe.customers.create({
    email: owner.email,
    name: owner.companyName,
    metadata: {
      fieldmate_owner_id: ownerId,
      province: owner.province,
    },
  });

  await prisma.owner.update({
    where: { id: ownerId },
    data: { stripeCustomerId: customer.id },
  });

  return customer.id;
}

// ============================================================
// FLOW 2: Create a Subscription for an Owner
// Super Admin assigns a pricing plan to the Owner
// ============================================================

interface CreateSubscriptionInput {
  ownerId: string;
  priceId: string; // Stripe Price ID from the plan
  trialDays?: number;
}

export async function createOwnerSubscription(
  input: CreateSubscriptionInput
): Promise<Stripe.Subscription> {
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: input.ownerId },
  });

  if (!owner.stripeCustomerId) {
    throw new Error('Owner does not have a Stripe customer. Create one first.');
  }

  const subscription = await stripe.subscriptions.create({
    customer: owner.stripeCustomerId,
    items: [{ price: input.priceId }],
    trial_period_days: input.trialDays ?? 14,
    payment_behavior: 'default_incomplete',
    payment_settings: {
      save_default_payment_method: 'on_subscription',
    },
    metadata: {
      fieldmate_owner_id: input.ownerId,
    },
    expand: ['latest_invoice.payment_intent'],
  });

  await prisma.owner.update({
    where: { id: input.ownerId },
    data: {
      stripeSubscriptionId: subscription.id,
      subscriptionPlanId: input.priceId,
      subscriptionStatus: mapStripeStatus(subscription.status),
      trialEndsAt: subscription.trial_end
        ? new Date(subscription.trial_end * 1000)
        : null,
    },
  });

  return subscription;
}

// ============================================================
// FLOW 3: Cancel / Pause / Resume a Subscription
// Super Admin controls subscription lifecycle
// ============================================================

export async function cancelOwnerSubscription(
  ownerId: string,
  immediately: boolean = false
): Promise<void> {
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: ownerId },
  });

  if (!owner.stripeSubscriptionId) {
    throw new Error('Owner has no active subscription.');
  }

  if (immediately) {
    await stripe.subscriptions.cancel(owner.stripeSubscriptionId);
  } else {
    await stripe.subscriptions.update(owner.stripeSubscriptionId, {
      cancel_at_period_end: true,
    });
  }

  await prisma.owner.update({
    where: { id: ownerId },
    data: { subscriptionStatus: 'CANCELED' },
  });
}

export async function pauseOwnerSubscription(
  ownerId: string
): Promise<void> {
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: ownerId },
  });

  if (!owner.stripeSubscriptionId) {
    throw new Error('Owner has no active subscription.');
  }

  await stripe.subscriptions.update(owner.stripeSubscriptionId, {
    pause_collection: { behavior: 'mark_uncollectible' },
  });

  await prisma.owner.update({
    where: { id: ownerId },
    data: { subscriptionStatus: 'PAUSED' },
  });
}

export async function resumeOwnerSubscription(
  ownerId: string
): Promise<void> {
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: ownerId },
  });

  if (!owner.stripeSubscriptionId) {
    throw new Error('Owner has no active subscription.');
  }

  await stripe.subscriptions.update(owner.stripeSubscriptionId, {
    pause_collection: '',
  } as any);

  await prisma.owner.update({
    where: { id: ownerId },
    data: { subscriptionStatus: 'ACTIVE' },
  });
}

// ============================================================
// FLOW 4: Toggle pricing visibility (Super Admin)
// ============================================================

export async function togglePricingVisibility(
  show: boolean
): Promise<void> {
  await prisma.platformConfig.updateMany({
    data: { showPricing: show },
  });
}

// ============================================================
// FLOW 5: Stripe Webhook Handler
// Keeps local DB in sync with Stripe events
// ============================================================

export async function handleStripeWebhook(
  event: Stripe.Event
): Promise<void> {
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription;
      const ownerId = sub.metadata.fieldmate_owner_id;
      if (!ownerId) break;

      await prisma.owner.update({
        where: { id: ownerId },
        data: {
          subscriptionStatus: mapStripeStatus(sub.status),
          trialEndsAt: sub.trial_end
            ? new Date(sub.trial_end * 1000)
            : null,
        },
      });
      break;
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      const ownerId = sub.metadata.fieldmate_owner_id;
      if (!ownerId) break;

      await prisma.owner.update({
        where: { id: ownerId },
        data: {
          subscriptionStatus: 'CANCELED',
          stripeSubscriptionId: null,
        },
      });
      break;
    }

    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice;
      const ownerId = invoice.subscription_details?.metadata?.fieldmate_owner_id;
      if (!ownerId) break;

      await prisma.stripeInvoiceRecord.upsert({
        where: { stripeInvoiceId: invoice.id },
        create: {
          ownerId,
          stripeInvoiceId: invoice.id,
          amountDue: invoice.amount_due,
          amountPaid: invoice.amount_paid,
          currency: invoice.currency,
          status: invoice.status || 'paid',
          invoiceUrl: invoice.hosted_invoice_url,
          periodStart: new Date(invoice.period_start * 1000),
          periodEnd: new Date(invoice.period_end * 1000),
        },
        update: {
          amountPaid: invoice.amount_paid,
          status: invoice.status || 'paid',
        },
      });
      break;
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      const ownerId = invoice.subscription_details?.metadata?.fieldmate_owner_id;
      if (!ownerId) break;

      await prisma.owner.update({
        where: { id: ownerId },
        data: { subscriptionStatus: 'PAST_DUE' },
      });
      break;
    }
  }
}

// ============================================================
// HELPER: Map Stripe status string → our enum
// ============================================================

function mapStripeStatus(status: string): SubscriptionStatus {
  const map: Record<string, SubscriptionStatus> = {
    trialing: 'TRIALING',
    active: 'ACTIVE',
    past_due: 'PAST_DUE',
    canceled: 'CANCELED',
    paused: 'PAUSED',
  };
  return map[status] || 'ACTIVE';
}
