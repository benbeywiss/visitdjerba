// src/services/paiement.js
// Gestion des paiements — Konnect (TND/Tunisie) + Stripe (EUR/international)
require('dotenv').config();

// ════════════════════════════════════════
// KONNECT — Paiement local tunisien
// https://api.konnect.network/api/v2/
// ════════════════════════════════════════
const konnect = {
  baseUrl: 'https://api.konnect.network/api/v2',
  apiKey:  process.env.KONNECT_API_KEY || '',
  walletId: process.env.KONNECT_WALLET_ID || '',

  // Initier un paiement Konnect
  async initierPaiement({ montant, devise = 'TND', reference, description, email, successUrl, failUrl }) {
    const response = await fetch(`${this.baseUrl}/payments/init-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
      },
      body: JSON.stringify({
        receiverWalletId: this.walletId,
        token:            devise,
        amount:           Math.round(montant * 1000), // Konnect attend les millimes
        type:             'immediate',
        description,
        acceptedPaymentMethods: ['wallet', 'bank_card', 'e-DINAR'],
        lifespan:         30,   // minutes
        checkoutForm:     true,
        addPaymentFeesToAmount: false,
        firstName:        email?.split('@')[0] || 'Client',
        lastName:         'VisitDjerba',
        email,
        orderId:          reference,
        webhook:          `${process.env.APP_URL}/api/paiements/webhook/konnect`,
        silentWebhook:    true,
        successUrl:       successUrl || `${process.env.FRONTEND_URL}/reservation/succes`,
        failUrl:          failUrl    || `${process.env.FRONTEND_URL}/reservation/echec`,
        theme:            'light',
      }),
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(`Konnect erreur : ${err.message || 'Paiement non initié'}`);
    }

    const data = await response.json();
    return {
      payUrl:    data.payUrl,
      paymentId: data.paymentRef,
      provider:  'konnect',
    };
  },

  // Vérifier le statut d'un paiement Konnect
  async verifierPaiement(paymentRef) {
    const response = await fetch(`${this.baseUrl}/payments/${paymentRef}`, {
      headers: { 'x-api-key': this.apiKey },
    });
    if (!response.ok) throw new Error('Impossible de vérifier le paiement Konnect');
    const data = await response.json();
    return {
      statut:    data.payment?.status === 'completed' ? 'paye'
               : data.payment?.status === 'pending'   ? 'en_cours' : 'echec',
      montant:   data.payment?.amount / 1000,
      reference: data.payment?.orderId,
      donnees:   data.payment,
    };
  },

  // Rembourser un paiement
  async rembourser(paymentRef, montant) {
    const response = await fetch(`${this.baseUrl}/payments/${paymentRef}/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
      },
      body: JSON.stringify({ amount: Math.round(montant * 1000) }),
    });
    if (!response.ok) throw new Error('Remboursement Konnect échoué');
    return await response.json();
  },
};

// ════════════════════════════════════════
// STRIPE — Paiement international (EUR)
// ════════════════════════════════════════
let stripe;
try {
  if (process.env.STRIPE_SECRET_KEY) {
    stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  }
} catch {
  // Stripe non installé — utiliser Konnect uniquement
}

const stripeService = {
  async initierPaiement({ montantEur, reference, description, email, successUrl, failUrl }) {
    if (!stripe) throw new Error('Stripe non configuré. Utilisez Konnect pour les paiements TND.');

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      customer_email: email,
      metadata: { reference, description },
      line_items: [{
        price_data: {
          currency: 'eur',
          product_data: { name: description || 'Réservation VisitDjerba' },
          unit_amount: Math.round(montantEur * 100), // centimes
        },
        quantity: 1,
      }],
      success_url: successUrl || `${process.env.FRONTEND_URL}/reservation/succes?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  failUrl    || `${process.env.FRONTEND_URL}/reservation/echec`,
    });

    return {
      payUrl:    session.url,
      paymentId: session.id,
      provider:  'stripe',
    };
  },

  async verifierPaiement(sessionId) {
    if (!stripe) throw new Error('Stripe non configuré');
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return {
      statut:  session.payment_status === 'paid' ? 'paye' : 'en_cours',
      montant: session.amount_total / 100,
      donnees: session,
    };
  },

  // Valider le webhook Stripe
  validerWebhook(payload, signature) {
    return stripe.webhooks.constructEvent(
      payload, signature, process.env.STRIPE_WEBHOOK_SECRET
    );
  },
};

// ════════════════════════════════════════
// EXPORTS
// ════════════════════════════════════════
module.exports = { konnect, stripe: stripeService };
