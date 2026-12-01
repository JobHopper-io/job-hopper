import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import Stripe from 'npm:stripe@14.21.0'
import { getStripeProductId } from '../_shared/stripe-products.ts'
import { checkCustomerOwnership } from '../_shared/stripe-customer-ownership.ts'
import { recordCheckoutStarted } from '../_shared/checkout-attempts.ts'
import {
  cyclePeriodAmountCents,
  CYCLE_CONFIG,
  normalizeBillingCycle,
} from '../_shared/billing-cycles.ts'

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') || '', {
  apiVersion: '2023-10-16',
  httpClient: Stripe.createFetchHttpClient(),
})

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const defaultSiteUrl = Deno.env.get('SITE_URL') || 'http://localhost:5173'

/** Standard trial for any base-plan checkout (Core or Premium). */
const STANDARD_TRIAL_DAYS = 7

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      throw new Error('No authorization header')
    }

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: { Authorization: authHeader },
        },
      }
    )

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } },
    )

    const {
      data: { user },
    } = await supabaseClient.auth.getUser()

    if (!user) {
      throw new Error('Unauthorized')
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, auth_user_id, email, first_name, last_name, stripe_customer_id')
      .eq('auth_user_id', user.id)
      .single()

    if (profileError || !profile) {
      throw new Error('User not found')
    }

    let customerId = profile.stripe_customer_id

    // Defense in depth: only reuse a stored customer that belongs to this profile (see
    // _shared/stripe-customer-ownership.ts). If it doesn't, or Stripe no longer has it, start
    // a fresh customer for this profile below rather than checking out under someone else's.
    if (customerId) {
      let ownershipFailure: string | null = null
      try {
        const existing = await stripe.customers.retrieve(customerId)
        const ownership = checkCustomerOwnership(existing, profile)
        if (!ownership.ok) ownershipFailure = ownership.reason
      } catch (err) {
        if ((err as { code?: string })?.code !== 'resource_missing') throw err
        ownershipFailure = 'customer not found in Stripe'
      }
      if (ownershipFailure) {
        console.error('create-checkout-session: stored customer not usable for this profile; creating a new one', {
          profileId: profile.id,
          reason: ownershipFailure,
        })
        customerId = null
      }
    }

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: profile.email,
        name: `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim() || undefined,
        metadata: {
          supabase_user_id: user.id,
          supabase_profile_id: profile.id,
        },
      })
      customerId = customer.id

      const { error: updateError } = await supabaseAdmin
        .from('profiles')
        .update({ stripe_customer_id: customerId })
        .eq('id', profile.id)

      if (updateError) {
        console.error('Failed to update profile.stripe_customer_id:', updateError)
      }
    }

    const { productIds = [], successUrl, cancelUrl, trialEnd, billingCycle } = await req.json()

    if (!Array.isArray(productIds) || productIds.length === 0) {
      throw new Error('productIds must be a non-empty array')
    }

    // Stripe requires every recurring line item in one subscription to share interval +
    // interval_count, so the cycle applies to the base plan and any subscription add-ons.
    const cycle = normalizeBillingCycle(billingCycle)
    const cycleCfg = CYCLE_CONFIG[cycle]

    const { data: products, error: productsError } = await supabaseAdmin
      .from('products')
      .select(
        'id, key, display_name, category, price_cents, stripe_product_id, available_for_purchase',
      )
      .in('id', productIds)

    if (productsError || !products?.length) {
      throw new Error('Products not found')
    }

    if (products.length !== productIds.length) {
      throw new Error('Some product ids are invalid')
    }

    if (products.some((p) => p.available_for_purchase === false)) {
      throw new Error('One or more selected products are not available for purchase.')
    }

    const basePlans = products.filter((p) => p.category === 'base_plan')
    const addons = products.filter((p) => p.category !== 'base_plan')
    if (basePlans.length > 1) {
      throw new Error('You may not purchase more than one base plan.')
    }

    const hasBasePlan = basePlans.length === 1
    if (!hasBasePlan && addons.length === 0) {
      throw new Error('Must include at least one base plan or at least one addon.')
    }

    const orderedProducts = hasBasePlan ? [basePlans[0], ...addons] : addons

    const stripeProductIdsBySupabaseId = new Map<string, string>()
    await Promise.all(
      orderedProducts.map(async (product) => {
        const stripeProductId = await getStripeProductId(product)
        stripeProductIdsBySupabaseId.set(product.id, stripeProductId)
      }),
    )

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
      orderedProducts.map((product) => {
        const stripeProductId = stripeProductIdsBySupabaseId.get(product.id)
        if (!stripeProductId) {
          throw new Error(`Missing Stripe product id for product ${product.id}`)
        }

        const priceData: Stripe.Checkout.SessionCreateParams.LineItem.PriceData = {
          currency: 'usd',
          unit_amount: product.price_cents,
          product: stripeProductId,
        }

        if (
          product.category === 'base_plan' ||
          product.category === 'subscription_addon'
        ) {
          priceData.unit_amount = cyclePeriodAmountCents(product.price_cents, cycle)
          priceData.recurring = {
            interval: cycleCfg.interval,
            interval_count: cycleCfg.intervalCount,
          }
        }

        return {
          price_data: priceData,
          quantity: 1,
        }
      })

    // Every remaining checkout is recurring: only base_plan/subscription_addon products are
    // ever selectable now (one-time products are gone), so this is always mode: 'subscription'.
    const subscriptionData: Stripe.Checkout.SessionCreateParams['subscription_data'] = {
      metadata: {
        profile_id: profile.id,
      },
    }
    if (typeof trialEnd === 'number' && trialEnd > 0) {
      subscriptionData.trial_end = trialEnd
    } else if (hasBasePlan) {
      subscriptionData.trial_period_days = STANDARD_TRIAL_DAYS
    }

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      // Card is mandatory even for the free trial: billing starts automatically when it ends.
      payment_method_collection: 'always',
      line_items: lineItems,
      mode: 'subscription',
      allow_promotion_codes: true,
      success_url:
        successUrl || `${defaultSiteUrl}/billing?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: cancelUrl || `${defaultSiteUrl}/billing`,
      metadata: { profile_id: profile.id },
      subscription_data: subscriptionData,
    })

    // Abandoned-checkout tracking; best effort, never blocks returning the checkout URL.
    await recordCheckoutStarted(supabaseAdmin, profile.id, session.id)

    return new Response(
      JSON.stringify({ sessionId: session.id, url: session.url }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.error('create-checkout-session: unhandled error', error)
    return new Response(
      JSON.stringify({ error: message }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      },
    )
  }
})
