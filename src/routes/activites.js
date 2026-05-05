// src/routes/activites.js
const express = require('express');
const { body, query: qv, param, validationResult } = require('express-validator');
const { query }  = require('../config/db');
const { verifierToken, estPartenaire, tokenOptionnel } = require('../middleware/auth');

const router = express.Router();

// ════════════════════════════════════════
// GET /api/activites
// ════════════════════════════════════════
router.get('/', tokenOptionnel, [
  qv('categorie').optional().isIn(['nautique','culture','nature','gastronomie','sport','famille','nuit']),
  qv('zone').optional().isInt(),
  qv('prix_max').optional().isFloat({ min: 0 }),
  qv('page').optional().isInt({ min: 1 }),
  qv('limite').optional().isInt({ min: 1, max: 50 }),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const { categorie, zone, prix_max, page = 1, limite = 12 } = req.query;
  const p = Math.max(1, parseInt(page));
  const l = Math.min(50, parseInt(limite));
  const offset = (p - 1) * l;

  const params = [];
  const conditions = ['a.actif = true'];

  if (categorie) { params.push(categorie); conditions.push(`a.categorie = $${params.length}`); }
  if (zone)      { params.push(zone);      conditions.push(`a.zone_id = $${params.length}`); }
  if (prix_max)  { params.push(prix_max);  conditions.push(`a.prix_adulte <= $${params.length}`); }

  const where = conditions.join(' AND ');

  try {
    const { rows: [{ total }] } = await query(
      `SELECT COUNT(*) AS total FROM activites a WHERE ${where}`, params
    );

    const { rows } = await query(`
      SELECT a.id, a.titre, a.description, a.categorie,
             a.prix_adulte, a.prix_enfant, a.devise,
             a.duree_minutes, a.capacite_max, a.images,
             a.note_moyenne, a.nb_avis, a.inclus,
             z.nom AS zone_nom
      FROM activites a
      LEFT JOIN zones z ON z.id = a.zone_id
      WHERE ${where}
      ORDER BY a.note_moyenne DESC, a.cree_le DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `, [...params, l, offset]);

    res.json({
      donnees: rows,
      pagination: { total: parseInt(total), page: p, limite: l, pages: Math.ceil(total / l) },
    });
  } catch (err) {
    console.error('GET /activites:', err);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des activités.' });
  }
});

// ════════════════════════════════════════
// GET /api/activites/:id
// ════════════════════════════════════════
router.get('/:id', [param('id').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur: 'ID invalide.' });

  try {
    const { rows } = await query(`
      SELECT a.*, z.nom AS zone_nom, z.lat AS zone_lat, z.lng AS zone_lng,
             u.nom AS partenaire_nom
      FROM activites a
      LEFT JOIN zones z ON z.id = a.zone_id
      LEFT JOIN utilisateurs u ON u.id = a.partenaire_id
      WHERE a.id = $1 AND a.actif = true
    `, [req.params.id]);

    if (!rows.length) return res.status(404).json({ erreur: 'Activité introuvable.' });

    const { rows: avis } = await query(`
      SELECT a.note, a.commentaire, a.cree_le, u.nom AS auteur
      FROM avis a LEFT JOIN utilisateurs u ON u.id = a.utilisateur_id
      WHERE a.ressource_id = $1 AND a.type_ressource = 'activite' AND a.valide = true
      ORDER BY a.cree_le DESC LIMIT 5
    `, [req.params.id]);

    res.json({ donnees: rows[0], avis });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur lors de la récupération.' });
  }
});

// ════════════════════════════════════════
// POST /api/activites  (partenaire)
// ════════════════════════════════════════
router.post('/', verifierToken, estPartenaire, [
  body('titre').trim().notEmpty().isLength({ max: 255 }),
  body('categorie').isIn(['nautique','culture','nature','gastronomie','sport','famille','nuit']),
  body('prix_adulte').isFloat({ min: 0 }),
  body('prix_enfant').optional().isFloat({ min: 0 }),
  body('duree_minutes').optional().isInt({ min: 1 }),
  body('capacite_max').optional().isInt({ min: 1 }),
  body('zone_id').optional().isInt(),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const {
    titre, description, categorie, zone_id, duree_minutes,
    prix_adulte, prix_enfant, capacite_max, age_minimum = 0,
    inclus = [], non_inclus = [], images = [], point_rdv,
  } = req.body;

  try {
    const { rows } = await query(`
      INSERT INTO activites
        (titre, description, categorie, zone_id, duree_minutes,
         prix_adulte, prix_enfant, capacite_max, age_minimum,
         inclus, non_inclus, images, point_rdv, partenaire_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING *
    `, [
      titre, description, categorie, zone_id, duree_minutes,
      prix_adulte, prix_enfant, capacite_max, age_minimum,
      JSON.stringify(inclus), JSON.stringify(non_inclus),
      JSON.stringify(images), point_rdv, req.utilisateur.id,
    ]);

    res.status(201).json({ message: 'Activité créée.', donnees: rows[0] });
  } catch (err) {
    console.error('POST /activites:', err);
    res.status(500).json({ erreur: 'Erreur lors de la création.' });
  }
});

// ════════════════════════════════════════
// DELETE /api/activites/:id
// ════════════════════════════════════════
router.delete('/:id', verifierToken, estPartenaire, [param('id').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur: 'ID invalide.' });

  try {
    const { rows } = await query('SELECT partenaire_id FROM activites WHERE id = $1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ erreur: 'Activité introuvable.' });
    if (req.utilisateur.role !== 'admin' && rows[0].partenaire_id !== req.utilisateur.id) {
      return res.status(403).json({ erreur: 'Action non autorisée.' });
    }
    await query('UPDATE activites SET actif = false WHERE id = $1', [req.params.id]);
    res.json({ message: 'Activité désactivée.' });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur lors de la suppression.' });
  }
});

module.exports = router;
