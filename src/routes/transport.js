// src/routes/transport.js
const express = require('express');
const { query: qv, param, body, validationResult } = require('express-validator');
const { query } = require('../config/db');
const { verifierToken, estPartenaire, tokenOptionnel } = require('../middleware/auth');

const router = express.Router();

router.get('/', tokenOptionnel, [
  qv('type').optional().isIn(['voiture','scooter','velo','taxi','bateau','navette','quad']),
  qv('page').optional().isInt({ min: 1 }),
], async (req, res) => {
  const { type, page = 1 } = req.query;
  const l = 12, offset = (Math.max(1, parseInt(page)) - 1) * l;
  const params = [];
  const conditions = ['disponible = true'];
  if (type) { params.push(type); conditions.push(`type = $${params.length}`); }
  const where = conditions.join(' AND ');

  try {
    const { rows: [{ total }] } = await query(
      `SELECT COUNT(*) AS total FROM transport WHERE ${where}`, params
    );
    const { rows } = await query(
      `SELECT id, titre, type, marque_modele, prix_jour, prix_trajet, devise,
              capacite, permis_requis, images, caution
       FROM transport WHERE ${where} ORDER BY prix_jour ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, l, offset]
    );
    res.json({ donnees: rows, pagination: { total: parseInt(total), page: parseInt(page) } });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur récupération transport.' });
  }
});

router.get('/:id', [param('id').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur: 'ID invalide.' });
  try {
    const { rows } = await query('SELECT * FROM transport WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ erreur: 'Transport introuvable.' });
    res.json({ donnees: rows[0] });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur récupération.' });
  }
});

router.post('/', verifierToken, estPartenaire, [
  body('titre').trim().notEmpty(),
  body('type').isIn(['voiture','scooter','velo','taxi','bateau','navette','quad']),
  body('prix_jour').optional().isFloat({ min: 0 }),
  body('prix_trajet').optional().isFloat({ min: 0 }),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });
  const {
    titre, description, type, marque_modele,
    prix_jour, prix_trajet, caution, permis_requis = false,
    capacite = 1, images = [],
  } = req.body;
  try {
    const { rows } = await query(`
      INSERT INTO transport
        (titre, description, type, marque_modele, prix_jour, prix_trajet,
         caution, permis_requis, capacite, images, partenaire_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *
    `, [titre, description, type, marque_modele, prix_jour, prix_trajet,
        caution, permis_requis, capacite, JSON.stringify(images), req.utilisateur.id]);
    res.status(201).json({ message: 'Transport créé.', donnees: rows[0] });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur création transport.' });
  }
});

module.exports = router;
