// src/routes/reservations.js
// Système complet de réservation + paiement + webhooks
const express = require('express');
const { body, param, query: qv, validationResult } = require('express-validator');
const { query }    = require('../config/db');
const { verifierToken, estAdmin, tokenOptionnel } = require('../middleware/auth');
const { konnect, stripe } = require('../services/paiement');
const emailService = require('../services/email');

const router = express.Router();

// ── Calcul du prix total
const calculerPrix = (prixUnitaire, dateDebut, dateFin, nbAdultes, nbEnfants, prixEnfant) => {
  const debut = new Date(dateDebut);
  const fin   = dateFin ? new Date(dateFin) : debut;
  const nuits = Math.max(1, Math.ceil((fin - debut) / (1000*60*60*24)));
  const prixAdultes  = prixUnitaire * nbAdultes * nuits;
  const prixEnfants  = (prixEnfant || 0) * nbEnfants * nuits;
  return { prixTotal: prixAdultes + prixEnfants, nuits };
};

// ════════════════════════════════════════
// POST /api/reservations
// Créer une réservation
// ════════════════════════════════════════
router.post('/', tokenOptionnel, [
  body('type_ressource').isIn(['location','activite','transport']),
  body('ressource_id').isUUID(),
  body('date_debut').isDate({ format:'YYYY-MM-DD' }),
  body('date_fin').optional().isDate({ format:'YYYY-MM-DD' }),
  body('nb_adultes').isInt({ min:1, max:20 }),
  body('nb_enfants').optional().isInt({ min:0 }),
  body('contact_nom').trim().notEmpty().isLength({ max:100 }),
  body('contact_email').isEmail().normalizeEmail(),
  body('contact_tel').optional().trim(),
  body('notes_client').optional().trim().isLength({ max:500 }),
  body('methode_paiement').optional().isIn(['konnect','stripe']),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const {
    type_ressource, ressource_id, date_debut, date_fin,
    nb_adultes = 1, nb_enfants = 0,
    contact_nom, contact_email, contact_tel,
    notes_client, methode_paiement = 'konnect',
  } = req.body;

  try {
    // ── 1. Récupérer la ressource et son prix
    let ressource, prixUnitaire, prixEnfant, ressourceTitre;

    if (type_ressource === 'location') {
      const { rows } = await query('SELECT * FROM locations WHERE id=$1 AND disponible=true', [ressource_id]);
      if (!rows.length) return res.status(404).json({ erreur: 'Location introuvable ou indisponible.' });
      ressource     = rows[0];
      prixUnitaire  = parseFloat(ressource.prix_nuit);
      ressourceTitre = ressource.titre;
    } else if (type_ressource === 'activite') {
      const { rows } = await query('SELECT * FROM activites WHERE id=$1 AND actif=true', [ressource_id]);
      if (!rows.length) return res.status(404).json({ erreur: 'Activité introuvable.' });
      ressource     = rows[0];
      prixUnitaire  = parseFloat(ressource.prix_adulte);
      prixEnfant    = parseFloat(ressource.prix_enfant) || 0;
      ressourceTitre = ressource.titre;
      if (ressource.capacite_max) {
        const { rows: count } = await query(`
          SELECT COUNT(*) AS total FROM reservations
          WHERE ressource_id=$1 AND date_debut=$2 AND statut NOT IN ('annulee','remboursee')
        `, [ressource_id, date_debut]);
        if (parseInt(count[0].total) + nb_adultes + nb_enfants > ressource.capacite_max) {
          return res.status(409).json({ erreur: 'Capacité maximale atteinte pour cette date.' });
        }
      }
    } else {
      const { rows } = await query('SELECT * FROM transport WHERE id=$1 AND disponible=true', [ressource_id]);
      if (!rows.length) return res.status(404).json({ erreur: 'Transport introuvable.' });
      ressource     = rows[0];
      prixUnitaire  = parseFloat(ressource.prix_jour || ressource.prix_trajet);
      ressourceTitre = ressource.titre;
    }

    // ── 2. Vérifier disponibilité des dates
    if (type_ressource === 'location' && date_fin) {
      const { rows: conflit } = await query(`
        SELECT id FROM disponibilites
        WHERE ressource_id=$1 AND bloque=true
          AND (date_debut, date_fin) OVERLAPS ($2::date, $3::date)
      `, [ressource_id, date_debut, date_fin]);
      if (conflit.length) {
        return res.status(409).json({ erreur: 'Ces dates ne sont plus disponibles.' });
      }
    }

    // ── 3. Calculer le prix
    const { prixTotal } = calculerPrix(prixUnitaire, date_debut, date_fin, nb_adultes, nb_enfants, prixEnfant);

    // ── 4. Créer la réservation en base
    const { rows } = await query(`
      INSERT INTO reservations (
        utilisateur_id, type_ressource, ressource_id, ressource_titre,
        date_debut, date_fin, nb_adultes, nb_enfants,
        contact_nom, contact_email, contact_tel,
        prix_unitaire, prix_total, devise,
        paiement_methode, notes_client, statut, paiement_statut
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'en_attente','non_paye')
      RETURNING *
    `, [
      req.utilisateur?.id || null,
      type_ressource, ressource_id, ressourceTitre,
      date_debut, date_fin || null,
      nb_adultes, nb_enfants,
      contact_nom, contact_email, contact_tel || null,
      prixUnitaire, prixTotal, 'TND',
      methode_paiement, notes_client || null,
    ]);

    const reservation = rows[0];

    // ── 5. Bloquer les dates (locations)
    if (type_ressource === 'location' && date_fin) {
      await query(`
        INSERT INTO disponibilites (ressource_id, type_ressource, date_debut, date_fin, reservation_id)
        VALUES ($1,$2,$3,$4,$5)
      `, [ressource_id, type_ressource, date_debut, date_fin, reservation.id]);
    }

    // ── 6. Initier le paiement
    let paiementInfo = null;
    try {
      const successUrl = `${process.env.FRONTEND_URL}/reservation/succes?ref=${reservation.reference}`;
      const failUrl    = `${process.env.FRONTEND_URL}/reservation/echec?ref=${reservation.reference}`;

      if (methode_paiement === 'konnect') {
        paiementInfo = await konnect.initierPaiement({
          montant:    prixTotal,
          devise:     'TND',
          reference:  reservation.reference,
          description: `Réservation ${ressourceTitre} — VisitDjerba`,
          email:      contact_email,
          successUrl, failUrl,
        });
      } else if (methode_paiement === 'stripe') {
        // Convertir TND → EUR (taux approximatif — utiliser une API en production)
        const montantEur = Math.round(prixTotal * 0.3 * 100) / 100;
        paiementInfo = await stripe.initierPaiement({
          montantEur,
          reference:  reservation.reference,
          description: `Réservation ${ressourceTitre} — VisitDjerba`,
          email:      contact_email,
          successUrl, failUrl,
        });
      }

      // Mettre à jour la référence de paiement en base
      if (paiementInfo) {
        await query(`
          UPDATE reservations SET paiement_ref=$1, paiement_statut='en_cours', modifie_le=NOW()
          WHERE id=$2
        `, [paiementInfo.paymentId, reservation.id]);

        // Logger dans paiements_log
        await query(`
          INSERT INTO paiements_log (reservation_id, methode, montant, devise, statut, provider_ref)
          VALUES ($1,$2,$3,'TND','initiated',$4)
        `, [reservation.id, methode_paiement, prixTotal, paiementInfo.paymentId]);
      }
    } catch (paiErr) {
      console.error('Erreur initiation paiement:', paiErr.message);
      // On garde la réservation même si le paiement échoue — l'utilisateur peut réessayer
    }

    // ── 7. Email de confirmation
    try {
      await emailService.envoyerConfirmation({
        nom:        contact_nom,
        reference:  reservation.reference,
        titre:      ressourceTitre,
        dateDebut:  date_debut,
        dateFin:    date_fin,
        nbPersonnes:`${nb_adultes} adulte${nb_adultes>1?'s':''}`
                   + (nb_enfants ? `, ${nb_enfants} enfant${nb_enfants>1?'s':''}` : ''),
        prixTotal:  prixTotal.toFixed(2),
        payUrl:     paiementInfo?.payUrl,
        contact_email,
      });
    } catch (mailErr) {
      console.error('Erreur email confirmation:', mailErr.message);
    }

    res.status(201).json({
      message:    'Réservation créée avec succès.',
      reference:  reservation.reference,
      prixTotal,
      paiement:   paiementInfo ? { url: paiementInfo.payUrl, provider: paiementInfo.provider } : null,
      reservation: {
        id:        reservation.id,
        reference: reservation.reference,
        statut:    reservation.statut,
        paiement_statut: 'en_cours',
      },
    });
  } catch (err) {
    console.error('POST /reservations:', err);
    res.status(500).json({ erreur: 'Erreur lors de la création de la réservation.' });
  }
});

// ════════════════════════════════════════
// GET /api/reservations/mes-reservations
// Réservations de l'utilisateur connecté
// ════════════════════════════════════════
router.get('/mes-reservations', verifierToken, [
  qv('page').optional().isInt({ min:1 }),
  qv('statut').optional().isIn(['en_attente','confirmee','annulee','terminee']),
], async (req, res) => {
  const { page=1, statut } = req.query;
  const l=10, offset=(Math.max(1,parseInt(page))-1)*l;
  const params = [req.utilisateur.id];
  let where = 'utilisateur_id=$1';
  if (statut) { params.push(statut); where += ` AND statut=$${params.length}`; }

  try {
    const { rows:[{total}] } = await query(
      `SELECT COUNT(*) AS total FROM reservations WHERE ${where}`, params
    );
    const { rows } = await query(`
      SELECT id, reference, type_ressource, ressource_titre,
             date_debut, date_fin, nb_adultes, nb_enfants,
             prix_total, devise, statut, paiement_statut,
             cree_le
      FROM reservations WHERE ${where}
      ORDER BY cree_le DESC
      LIMIT $${params.length+1} OFFSET $${params.length+2}
    `, [...params, l, offset]);

    res.json({
      donnees: rows,
      pagination: { total:parseInt(total), page:parseInt(page), limite:l, pages:Math.ceil(total/l) },
    });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur lors de la récupération.' });
  }
});

// ════════════════════════════════════════
// GET /api/reservations/:id
// Détail d'une réservation
// ════════════════════════════════════════
router.get('/:id', verifierToken, [param('id').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur:'ID invalide.' });

  try {
    const { rows } = await query('SELECT * FROM reservations WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ erreur:'Réservation introuvable.' });
    const r = rows[0];
    if (req.utilisateur.role !== 'admin' && r.utilisateur_id !== req.utilisateur.id) {
      return res.status(403).json({ erreur:'Accès non autorisé.' });
    }
    res.json({ donnees: r });
  } catch (err) {
    res.status(500).json({ erreur:'Erreur lors de la récupération.' });
  }
});

// ════════════════════════════════════════
// GET /api/reservations/ref/:reference
// Récupérer par référence (sans auth)
// ════════════════════════════════════════
router.get('/ref/:reference', async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT id,reference,type_ressource,ressource_titre,date_debut,date_fin,prix_total,devise,statut,paiement_statut FROM reservations WHERE reference=$1',
      [req.params.reference.toUpperCase()]
    );
    if (!rows.length) return res.status(404).json({ erreur:'Réservation introuvable.' });
    res.json({ donnees: rows[0] });
  } catch (err) {
    res.status(500).json({ erreur:'Erreur lors de la récupération.' });
  }
});

// ════════════════════════════════════════
// POST /api/reservations/:id/annuler
// Annuler une réservation
// ════════════════════════════════════════
router.post('/:id/annuler', verifierToken, [
  param('id').isUUID(),
  body('raison').optional().trim().isLength({ max:500 }),
], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur:'ID invalide.' });

  try {
    const { rows } = await query('SELECT * FROM reservations WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ erreur:'Réservation introuvable.' });
    const r = rows[0];

    if (req.utilisateur.role !== 'admin' && r.utilisateur_id !== req.utilisateur.id) {
      return res.status(403).json({ erreur:'Accès non autorisé.' });
    }
    if (['annulee','terminee'].includes(r.statut)) {
      return res.status(409).json({ erreur:'Cette réservation ne peut plus être annulée.' });
    }

    await query(`
      UPDATE reservations SET
        statut='annulee', annulation_raison=$1, annulation_date=NOW(), modifie_le=NOW()
      WHERE id=$2
    `, [req.body.raison || null, req.params.id]);

    // Libérer les dates
    await query('DELETE FROM disponibilites WHERE reservation_id=$1', [req.params.id]);

    // Email d'annulation
    try {
      await emailService.envoyerAnnulation({
        nom:        r.contact_nom,
        reference:  r.reference,
        titre:      r.ressource_titre,
        raison:     req.body.raison,
        contact_email: r.contact_email,
      });
    } catch {}

    res.json({ message:'Réservation annulée avec succès.' });
  } catch (err) {
    console.error('POST /annuler:', err);
    res.status(500).json({ erreur:'Erreur lors de l\'annulation.' });
  }
});

// ════════════════════════════════════════
// POST /api/paiements/webhook/konnect
// Webhook Konnect — appel automatique
// ════════════════════════════════════════
router.post('/webhooks/konnect', express.raw({ type:'*/*' }), async (req, res) => {
  try {
    const { payment_ref, order_id, status } = req.body;
    if (!order_id) return res.status(400).send('Référence manquante');

    const { rows } = await query(
      'SELECT * FROM reservations WHERE reference=$1', [order_id]
    );
    if (!rows.length) return res.status(404).send('Réservation introuvable');

    const r = rows[0];
    const newStatut = status === 'completed' ? 'paye'
                    : status === 'failed'    ? 'echec' : 'en_cours';

    await query(`
      UPDATE reservations SET
        paiement_statut=$1,
        paiement_date=${newStatut==='paye' ? 'NOW()' : 'paiement_date'},
        statut=${newStatut==='paye' ? "'confirmee'" : 'statut'},
        modifie_le=NOW()
      WHERE reference=$2
    `, [newStatut, order_id]);

    // Logger
    await query(`
      INSERT INTO paiements_log (reservation_id, methode, montant, devise, statut, provider_ref)
      VALUES ($1,'konnect',$2,'TND',$3,$4)
    `, [r.id, r.prix_total, newStatut, payment_ref]);

    // Email paiement reçu
    if (newStatut === 'paye') {
      try {
        await emailService.envoyerPaiementRecu({
          nom:      r.contact_nom,
          reference:r.reference,
          montant:  r.prix_total,
          methode:  'Konnect',
          titre:    r.ressource_titre,
          contact_email: r.contact_email,
        });
      } catch {}
    }

    res.send('OK');
  } catch (err) {
    console.error('Webhook Konnect:', err);
    res.status(500).send('Erreur');
  }
});

// ════════════════════════════════════════
// POST /api/paiements/webhook/stripe
// Webhook Stripe
// ════════════════════════════════════════
router.post('/webhooks/stripe', express.raw({ type:'application/json' }), async (req, res) => {
  try {
    const sig = req.headers['stripe-signature'];
    let event;
    try {
      event = stripe.validerWebhook(req.body, sig);
    } catch {
      return res.status(400).send('Signature invalide');
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const reference = session.metadata?.reference;
      if (reference) {
        const { rows } = await query('SELECT * FROM reservations WHERE reference=$1', [reference]);
        if (rows.length) {
          await query(`
            UPDATE reservations SET
              paiement_statut='paye', statut='confirmee',
              paiement_date=NOW(), paiement_ref=$1, modifie_le=NOW()
            WHERE reference=$2
          `, [session.id, reference]);

          await emailService.envoyerPaiementRecu({
            nom:      rows[0].contact_nom,
            reference:rows[0].reference,
            montant:  rows[0].prix_total,
            methode:  'Stripe / Carte bancaire',
            titre:    rows[0].ressource_titre,
            contact_email: rows[0].contact_email,
          });
        }
      }
    }
    res.json({ received: true });
  } catch (err) {
    console.error('Webhook Stripe:', err);
    res.status(500).send('Erreur');
  }
});

// ════════════════════════════════════════
// GET /api/reservations (admin)
// Toutes les réservations
// ════════════════════════════════════════
router.get('/', verifierToken, estAdmin, [
  qv('statut').optional(),
  qv('page').optional().isInt({ min:1 }),
], async (req, res) => {
  const { statut, page=1 } = req.query;
  const l=20, offset=(Math.max(1,parseInt(page))-1)*l;
  const params=[];
  let where='1=1';
  if (statut) { params.push(statut); where+=` AND statut=$${params.length}`; }

  try {
    const { rows:[{total}] } = await query(
      `SELECT COUNT(*) AS total FROM reservations WHERE ${where}`, params
    );
    const { rows } = await query(`
      SELECT r.*, u.nom AS utilisateur_nom
      FROM reservations r LEFT JOIN utilisateurs u ON u.id=r.utilisateur_id
      WHERE ${where} ORDER BY r.cree_le DESC
      LIMIT $${params.length+1} OFFSET $${params.length+2}
    `, [...params, l, offset]);

    res.json({ donnees:rows, pagination:{ total:parseInt(total), page:parseInt(page) } });
  } catch (err) {
    res.status(500).json({ erreur:'Erreur récupération.' });
  }
});

// ════════════════════════════════════════
// GET /api/reservations/disponibilites/:id
// Dates bloquées d'une ressource
// ════════════════════════════════════════
router.get('/disponibilites/:ressource_id', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT date_debut, date_fin FROM disponibilites
      WHERE ressource_id=$1 AND bloque=true AND date_fin >= NOW()::date
      ORDER BY date_debut
    `, [req.params.ressource_id]);
    res.json({ donnees: rows });
  } catch (err) {
    res.status(500).json({ erreur:'Erreur récupération disponibilités.' });
  }
});

module.exports = router;
