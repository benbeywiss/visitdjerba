// src/services/email.js
// Emails automatiques — confirmation, annulation, rappel
// Utilise Nodemailer (SMTP) — configurable avec Gmail, Mailgun, SendGrid
require('dotenv').config();

let transporter;
try {
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({
    host:   process.env.SMTP_HOST || 'smtp.gmail.com',
    port:   parseInt(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
    },
  });
} catch {
  console.warn('⚠️  Nodemailer non installé — emails désactivés. npm install nodemailer');
}

// ── Template de base commun
const templateBase = (contenu) => `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { font-family: 'Segoe UI', Arial, sans-serif; background: #f2f5f9; margin: 0; padding: 24px; }
    .card { max-width: 560px; margin: 0 auto; background: #fff; border-radius: 16px;
            overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08); }
    .header { background: linear-gradient(135deg, #0d2233 0%, #1a6b8a 100%);
               padding: 32px; text-align: center; }
    .logo { font-size: 24px; font-weight: 700; color: #fff; letter-spacing: -0.3px; }
    .logo span { color: #38b8d0; }
    .body { padding: 32px; }
    h1 { font-size: 22px; color: #0d2233; margin: 0 0 16px; font-weight: 700; }
    p { font-size: 15px; color: #444; line-height: 1.65; margin: 0 0 14px; }
    .info-box { background: #f0f8fb; border-left: 3px solid #38b8d0;
                border-radius: 8px; padding: 16px 20px; margin: 20px 0; }
    .info-row { display: flex; justify-content: space-between; padding: 6px 0;
                font-size: 14px; border-bottom: 1px solid rgba(0,0,0,0.06); }
    .info-row:last-child { border-bottom: none; font-weight: 700; color: #0d2233; }
    .info-label { color: #6b7280; }
    .btn { display: inline-block; background: linear-gradient(135deg, #1a6b8a, #38b8d0);
           color: #fff; text-decoration: none; padding: 13px 28px;
           border-radius: 10px; font-size: 15px; font-weight: 600; margin: 8px 0; }
    .footer { background: #f8fafc; padding: 20px 32px; text-align: center;
               font-size: 12px; color: #9ca3af; border-top: 1px solid #e5e7eb; }
    .footer a { color: #38b8d0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo">Visit<span>Djerba</span></div>
    </div>
    ${contenu}
    <div class="footer">
      <p>© 2026 VisitDjerba · <a href="https://visitdjerba.tn">visitdjerba.tn</a></p>
      <p>Île de Djerba, Tunisie — contact@visitdjerba.tn</p>
    </div>
  </div>
</body>
</html>
`;

// ════════════════════════════════════════
// TEMPLATES
// ════════════════════════════════════════
const templates = {

  // Confirmation de réservation
  confirmation: ({ nom, reference, titre, dateDebut, dateFin, nbPersonnes, prixTotal, payUrl }) =>
    templateBase(`
      <div class="body">
        <h1>✅ Réservation confirmée !</h1>
        <p>Bonjour <strong>${nom}</strong>,</p>
        <p>Votre réservation sur VisitDjerba a bien été enregistrée. Voici le récapitulatif :</p>
        <div class="info-box">
          <div class="info-row"><span class="info-label">Référence</span><span><strong>${reference}</strong></span></div>
          <div class="info-row"><span class="info-label">Prestation</span><span>${titre}</span></div>
          <div class="info-row"><span class="info-label">Date d'arrivée</span><span>${dateDebut}</span></div>
          ${dateFin ? `<div class="info-row"><span class="info-label">Date de départ</span><span>${dateFin}</span></div>` : ''}
          <div class="info-row"><span class="info-label">Personnes</span><span>${nbPersonnes}</span></div>
          <div class="info-row"><span class="info-label">Total</span><span>${prixTotal} TND</span></div>
        </div>
        ${payUrl ? `
          <p>Pour finaliser votre réservation, procédez au paiement sécurisé :</p>
          <a href="${payUrl}" class="btn">Payer maintenant — ${prixTotal} TND</a>
        ` : '<p>✅ Paiement reçu. Profitez bien de votre séjour à Djerba !</p>'}
        <p>Pour toute question : <a href="mailto:contact@visitdjerba.tn">contact@visitdjerba.tn</a></p>
      </div>
    `),

  // Confirmation de paiement reçu
  paiementRecu: ({ nom, reference, montant, methode, titre }) =>
    templateBase(`
      <div class="body">
        <h1>💳 Paiement reçu !</h1>
        <p>Bonjour <strong>${nom}</strong>,</p>
        <p>Nous avons bien reçu votre paiement pour la réservation <strong>${reference}</strong>.</p>
        <div class="info-box">
          <div class="info-row"><span class="info-label">Prestation</span><span>${titre}</span></div>
          <div class="info-row"><span class="info-label">Montant payé</span><span>${montant} TND</span></div>
          <div class="info-row"><span class="info-label">Méthode</span><span>${methode}</span></div>
          <div class="info-row"><span class="info-label">Référence</span><span>${reference}</span></div>
        </div>
        <p>Votre place est confirmée. Vous pouvez consulter vos réservations sur votre espace personnel.</p>
        <a href="${process.env.FRONTEND_URL || 'https://visitdjerba.tn'}/mes-reservations" class="btn">Mes réservations</a>
      </div>
    `),

  // Annulation
  annulation: ({ nom, reference, titre, raison }) =>
    templateBase(`
      <div class="body">
        <h1>❌ Réservation annulée</h1>
        <p>Bonjour <strong>${nom}</strong>,</p>
        <p>Votre réservation <strong>${reference}</strong> (${titre}) a été annulée.</p>
        ${raison ? `<div class="info-box"><p style="margin:0;font-size:14px"><strong>Raison :</strong> ${raison}</p></div>` : ''}
        <p>Si un paiement a été effectué, le remboursement sera traité sous 5 à 10 jours ouvrables.</p>
        <p>Pour réserver à nouveau ou pour toute question :</p>
        <a href="${process.env.FRONTEND_URL || 'https://visitdjerba.tn'}" class="btn">Retour sur VisitDjerba</a>
      </div>
    `),

  // Rappel 24h avant
  rappel: ({ nom, reference, titre, dateDebut, pointRdv }) =>
    templateBase(`
      <div class="body">
        <h1>⏰ Rappel — Demain !</h1>
        <p>Bonjour <strong>${nom}</strong>,</p>
        <p>Votre prestation a lieu <strong>demain</strong>. Voici les informations importantes :</p>
        <div class="info-box">
          <div class="info-row"><span class="info-label">Réservation</span><span>${reference}</span></div>
          <div class="info-row"><span class="info-label">Prestation</span><span>${titre}</span></div>
          <div class="info-row"><span class="info-label">Date</span><span>${dateDebut}</span></div>
          ${pointRdv ? `<div class="info-row"><span class="info-label">Point de RDV</span><span>${pointRdv}</span></div>` : ''}
        </div>
        <p>Profitez bien de votre expérience à Djerba ! 🌴</p>
      </div>
    `),
};

// ════════════════════════════════════════
// FONCTION D'ENVOI
// ════════════════════════════════════════
async function envoyerEmail({ to, subject, html }) {
  if (!transporter) {
    console.log(`[Email simulé] À: ${to} | Sujet: ${subject}`);
    return { simule: true, message: 'Email simulé (Nodemailer non configuré)' };
  }
  try {
    const info = await transporter.sendMail({
      from: `"VisitDjerba" <${process.env.SMTP_USER || 'noreply@visitdjerba.tn'}>`,
      to, subject, html,
    });
    console.log(`✉️  Email envoyé : ${info.messageId}`);
    return info;
  } catch (err) {
    console.error('Erreur envoi email:', err.message);
    throw err;
  }
}

// ════════════════════════════════════════
// FONCTIONS MÉTIER
// ════════════════════════════════════════
module.exports = {
  async envoyerConfirmation(reservation) {
    return envoyerEmail({
      to:      reservation.contact_email,
      subject: `✅ Réservation ${reservation.reference} — VisitDjerba`,
      html:    templates.confirmation(reservation),
    });
  },

  async envoyerPaiementRecu(reservation) {
    return envoyerEmail({
      to:      reservation.contact_email,
      subject: `💳 Paiement reçu — ${reservation.reference}`,
      html:    templates.paiementRecu(reservation),
    });
  },

  async envoyerAnnulation(reservation) {
    return envoyerEmail({
      to:      reservation.contact_email,
      subject: `❌ Annulation ${reservation.reference} — VisitDjerba`,
      html:    templates.annulation(reservation),
    });
  },

  async envoyerRappel(reservation) {
    return envoyerEmail({
      to:      reservation.contact_email,
      subject: `⏰ Rappel — Votre réservation demain !`,
      html:    templates.rappel(reservation),
    });
  },
};
