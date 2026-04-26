// ============================================================
// FIELDMATE BETA 1 — Stripe Bootstrap (IaC)
// Initializes Stripe products/prices programmatically
// Runs on server startup — idempotent
// ============================================================

import Stripe from 'stripe';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ============================================================
// FIELDMATE PRICING PLANS
// ============================================================

interface PlanDefinition {
  name: string;
  description: string;
  features: string[];
  monthlyPriceCad: number; // in dollars
  yearlyPriceCad: number;
  maxEmployees: number;
  maxAdmins: number;
  maxSiteAdmins: number;
  storageGb: number;
  metadata: Record<string, string>;
}

const PLANS: PlanDefinition[] = [
  {
    name: 'Fieldmate Starter',
    description: 'For small construction teams getting started',
    features: [
      'Up to 10 employees',
      'GPS check-in/out',
      'Basic payroll',
      '10 GB storage',
      'Email support',
    ],
    monthlyPriceCad: 99,
    yearlyPriceCad: 990,
    maxEmployees: 10,
    maxAdmins: 1,
    maxSiteAdmins: 1,
    storageGb: 10,
    metadata: { plan_tier: 'starter' },
  },
  {
    name: 'Fieldmate Professional',
    description: 'For growing construction companies',
    features: [
      'Up to 50 employees',
      'GPS check-in/out + geofencing',
      'Full Canadian payroll engine',
      'Live Site TV',
      '25 GB storage',
      'Priority support',
    ],
    monthlyPriceCad: 249,
    yearlyPriceCad: 2490,
    maxEmployees: 50,
    maxAdmins: 2,
    maxSiteAdmins: 4,
    storageGb: 25,
    metadata: { plan_tier: 'professional' },
  },
  {
    name: 'Fieldmate Enterprise',
    description: 'For large construction operations',
    features: [
      'Unlimited employees',
      'Full platform access',
      'Advanced reporting & analytics',
      'API access',
      '100 GB storage',
      'Dedicated account manager',
      'Custom integrations',
    ],
    monthlyPriceCad: 599,
    yearlyPriceCad: 5990,
    maxEmployees: 999,
    maxAdmins: 5,
    maxSiteAdmins: 10,
    storageGb: 100,
    metadata: { plan_tier: 'enterprise' },
  },
];

// ============================================================
// BOOTSTRAP FUNCTION
// ============================================================

export async function bootstrapStripe(): Promise<void> {
  const secretKey = process.env.STRIPE_SECRET_KEY;

  if (!secretKey || secretKey.startsWith('sk_test_...')) {
    console.log('⏭️  Stripe bootstrap skipped — no valid API key configured');
    return;
  }

  const stripe = new Stripe(secretKey, {
    apiVersion: '2025-02-24.acacia',
  });

  console.log('\n💳 Stripe Bootstrap — Verifying products and prices...\n');

  for (const plan of PLANS) {
    try {
      // --- Check if product already exists ---
      const existingProducts = await stripe.products.search({
        query: `metadata["plan_tier"]:"${plan.metadata.plan_tier}"`,
      });

      let product: Stripe.Product;

      if (existingProducts.data.length > 0) {
        product = existingProducts.data[0];
        console.log(`  ⏭️  Product exists: ${product.name} (${product.id})`);

        // Update description/features if changed
        await stripe.products.update(product.id, {
          name: plan.name,
          description: plan.description,
          metadata: {
            ...plan.metadata,
            max_employees: String(plan.maxEmployees),
            max_admins: String(plan.maxAdmins),
            max_site_admins: String(plan.maxSiteAdmins),
            storage_gb: String(plan.storageGb),
          },
        });
      } else {
        // Create the product
        product = await stripe.products.create({
          name: plan.name,
          description: plan.description,
          metadata: {
            ...plan.metadata,
            max_employees: String(plan.maxEmployees),
            max_admins: String(plan.maxAdmins),
            max_site_admins: String(plan.maxSiteAdmins),
            storage_gb: String(plan.storageGb),
          },
        });
        console.log(`  ✅ Product created: ${product.name} (${product.id})`);
      }

      // --- Ensure monthly price exists ---
      const monthlyPrices = await stripe.prices.list({
        product: product.id,
        type: 'recurring',
        active: true,
        limit: 10,
      });

      const hasMonthly = monthlyPrices.data.some(
        (p) =>
          p.recurring?.interval === 'month' &&
          p.unit_amount === plan.monthlyPriceCad * 100
      );

      if (!hasMonthly) {
        const monthlyPrice = await stripe.prices.create({
          product: product.id,
          unit_amount: plan.monthlyPriceCad * 100,
          currency: 'cad',
          recurring: { interval: 'month' },
          metadata: {
            plan_tier: plan.metadata.plan_tier,
            billing_cycle: 'monthly',
          },
        });
        console.log(
          `    ✅ Monthly price: $${plan.monthlyPriceCad}/mo (${monthlyPrice.id})`
        );
      } else {
        console.log(`    ⏭️  Monthly price exists: $${plan.monthlyPriceCad}/mo`);
      }

      // --- Ensure yearly price exists ---
      const hasYearly = monthlyPrices.data.some(
        (p) =>
          p.recurring?.interval === 'year' &&
          p.unit_amount === plan.yearlyPriceCad * 100
      );

      if (!hasYearly) {
        const yearlyPrice = await stripe.prices.create({
          product: product.id,
          unit_amount: plan.yearlyPriceCad * 100,
          currency: 'cad',
          recurring: { interval: 'year' },
          metadata: {
            plan_tier: plan.metadata.plan_tier,
            billing_cycle: 'yearly',
          },
        });
        console.log(
          `    ✅ Yearly price: $${plan.yearlyPriceCad}/yr (${yearlyPrice.id})`
        );
      } else {
        console.log(`    ⏭️  Yearly price exists: $${plan.yearlyPriceCad}/yr`);
      }
    } catch (error: any) {
      console.error(
        `  ❌ Failed to bootstrap plan "${plan.name}":`,
        error.message
      );
    }
  }

  // --- Store active price IDs in platform_config ---
  try {
    const allProducts = await stripe.products.list({
      active: true,
      limit: 20,
    });

    const priceMap: Record<string, { monthly?: string; yearly?: string }> = {};

    for (const prod of allProducts.data) {
      const tier = prod.metadata?.plan_tier;
      if (!tier) continue;

      const prices = await stripe.prices.list({
        product: prod.id,
        active: true,
        limit: 10,
      });

      priceMap[tier] = {};
      for (const p of prices.data) {
        if (p.recurring?.interval === 'month') priceMap[tier].monthly = p.id;
        if (p.recurring?.interval === 'year') priceMap[tier].yearly = p.id;
      }
    }

    // Update platform config with price IDs
    const config = await prisma.platformConfig.findFirst();
    if (config) {
      await prisma.auditLog.create({
        data: {
          employeeId: 'SYSTEM',
          action: 'STRIPE_BOOTSTRAP',
          entityType: 'PlatformConfig',
          entityId: config.id,
          metadata: { priceMap, bootstrappedAt: new Date().toISOString() },
        },
      });
    }

    console.log('\n  📋 Active Price Map:', JSON.stringify(priceMap, null, 2));
  } catch (error: any) {
    console.error('  ⚠️  Failed to sync price map:', error.message);
  }

  console.log('\n✅ Stripe bootstrap complete.\n');
}
