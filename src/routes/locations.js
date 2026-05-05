// src/routes/locations.js
// CRUD complet pour les locations vacances
const express = require('express');
const { body, query: qv, param, validationResult } = require('express-validator');
const { query }  = require('../config/db');
const { verifierToken, estPartenaire, tokenOptionnel } = require('../middleware/auth');

const router = express.Router();

// ── Utilitaire pagination
const paginer = (page = 1, limite = 12) => {
  const p = Math.max(1, parseInt(page));
  const l = Math.min(50, Math.max(1, parseInt(limite)));
  return { offset: (p - 1) * l, limite: l, page: p };
};

// ════════════════════════════════════════
// GET /api/locations
// Liste avec filtres, tri, pagination
// ════════════════════════════════════════
router.get('/', tokenOptionnel, [
  qv('zone').optional().isInt(),
  qv('type').optional().isIn(['villa','appartement','riad','bungalow','studio','penthouse']),
  qv('prix_min').optional().isFloat({ min: 0 }),
  qv('prix_max').optional().isFloat({ min: 0 }),
  qv('chambres').optional().isInt({ min: 1 }),
  qv('capacite').optional().isInt({ min: 1 }),
  qv('source').optional().isIn(['airbnb','booking','local']),
  qv('tri').optional().isIn(['prix_asc','prix_desc','note','recent']),
  qv('page').optional().isInt({ min: 1 }),
  qv('limite').optional().isInt({ min: 1, max: 50 }),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const { zone, type, prix_min, prix_max, chambres, capacite, source, tri = 'recent', page, limite } = req.query;
  const { offset, limite: lim, page: p } = paginer(page, limite);

  const params = [];
  const conditions = ['l.disponible = true'];

  if (zone)      { params.push(zone);      conditions.push(`l.zone_id = $${params.length}`); }
  if (type)      { params.push(type);      conditions.push(`l.type = $${params.length}`); }
  if (prix_min)  { params.push(prix_min);  conditions.push(`l.prix_nuit >= $${params.length}`); }
  if (prix_max)  { params.push(prix_max);  conditions.push(`l.prix_nuit <= $${params.length}`); }
  if (chambres)  { params.push(chambres);  conditions.push(`l.chambres >= $${params.length}`); }
  if (capacite)  { params.push(capacite);  conditions.push(`l.capacite >= $${params.length}`); }
  if (source)    { params.push(source);    conditions.push(`l.source = $${params.length}`); }

  const ordres = {
    prix_asc:  'l.prix_nuit ASC',
    prix_desc: 'l.prix_nuit DESC',
    note:      'l.note_moyenne DESC',
    recent:    'l.cree_le DESC',
  };

  const where = conditions.join(' AND ');

  try {
    // Compte total pour la pagination
    const { rows: [{ total }] } = await query(
      `SELECT COUNT(*) AS total FROM locations l WHERE ${where}`,
      params
    );

    // Résultats paginés
    const { rows } = await query(`
      SELECT
        l.id, l.titre, l.type, l.prix_nuit, l.devise,
        l.chambres, l.salles_bain, l.capacite, l.surface_m2,
        l.images, l.source, l.note_moyenne, l.nb_avis,
        l.equipements, l.cree_le,
        z.nom AS zone_nom, z.slug AS zone_slug
      FROM locations l
      LEFT JOIN zones z ON z.id = l.zone_id
      WHERE ${where}
      ORDER BY ${ordres[tri]}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `, [...params, lim, offset]);

    res.json({
      donnees: rows,
      pagination: {
        total: parseInt(total),
        page: p,
        limite: lim,
        pages: Math.ceil(total / lim),
      },
    });
  } catch (err) {
    console.error('GET /locations:', err);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des locations.' });
  }
});

// ════════════════════════════════════════
// GET /api/locations/:id
// Détail d'une location + avis
// ════════════════════════════════════════
router.get('/:id', tokenOptionnel, [
  param('id').isUUID(),
], async (req, res) => {
  if (!validationResult(req).isEmpty()) {
    return res.status(400).json({ erreur: 'ID invalide.' });
  }

  try {
    const { rows } = await query(`
      SELECT
        l.*,
        z.nom AS zone_nom, z.slug AS zone_slug, z.lat AS zone_lat, z.lng AS zone_lng,
        u.nom AS partenaire_nom
      FROM locations l
      LEFT JOIN zones z ON z.id = l.zone_id
      LEFT JOIN utilisateurs u ON u.id = l.partenaire_id
      WHERE l.id = $1
    `, [req.params.id]);

    if (!rows.length) return res.status(404).json({ erreur: 'Location introuvable.' });

    // Avis associés (5 derniers)
    const { rows: avis } = await query(`
      SELECT a.note, a.titre, a.commentaire, a.pays_origine, a.cree_le,
             u.nom AS auteur
      FROM avis a
      LEFT JOIN utilisateurs u ON u.id = a.utilisateur_id
      WHERE a.ressource_id = $1 AND a.type_ressource = 'location' AND a.valide = true
      ORDER BY a.cree_le DESC LIMIT 5
    `, [req.params.id]);

    res.json({ donnees: rows[0], avis });
  } catch (err) {
    console.error('GET /locations/:id:', err);
    res.status(500).json({ erreur: 'Erreur lors de la récupération.' });
  }
});

// ════════════════════════════════════════
// POST /api/locations
// Créer une annonce (partenaire/admin)
// ════════════════════════════════════════
router.post('/', verifierToken, estPartenaire, [
  body('titre').trim().notEmpty().isLength({ max: 255 }),
  body('type').isIn(['villa','appartement','riad','bungalow','studio','penthouse']),
  body('prix_nuit').isFloat({ min: 1 }),
  body('zone_id').optional().isInt(),
  body('chambres').optional().isInt({ min: 1 }),
  body('capacite').optional().isInt({ min: 1 }),
  body('description').optional().trim(),
  body('equipements').optional().isArray(),
  body('images').optional().isArray(),
  body('source').optional().isIn(['airbnb','booking','local','autre']),
  body('source_url').optional().isURL(),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const {
    titre, description, type, zone_id, adresse,
    prix_nuit, chambres = 1, salles_bain = 1, capacite = 2,
    surface_m2, equipements = [], images = [],
    source = 'local', source_url,
  } = req.body;

  try {
    const { rows } = await query(`
      INSERT INTO locations
        (titre, description, type, zone_id, adresse, prix_nuit,
         chambres, salles_bain, capacite, surface_m2,
         equipements, images, source, source_url, partenaire_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      RETURNING *
    `, [
      titre, description, type, zone_id, adresse, prix_nuit,
      chambres, salles_bain, capacite, surface_m2,
      JSON.stringify(equipements), JSON.stringify(images),
      source, source_url, req.utilisateur.id,
    ]);

    res.status(201).json({ message: 'Location créée avec succès.', donnees: rows[0] });
  } catch (err) {
    console.error('POST /locations:', err);
    res.status(500).json({ erreur: 'Erreur lors de la création.' });
  }
});

// ════════════════════════════════════════
// PUT /api/locations/:id  — Modifier
// ════════════════════════════════════════
router.put('/:id', verifierToken, estPartenaire, [
  param('id').isUUID(),
], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur: 'ID invalide.' });

  try {
    // Vérifie que la location appartient au partenaire (sauf admin)
    const { rows: existing } = await query(
      'SELECT partenaire_id FROM locations WHERE id = $1',
      [req.params.id]
    );
    if (!existing.length) return res.status(404).json({ erreur: 'Location introuvable.' });
    if (req.utilisateur.role !== 'admin' && existing[0].partenaire_id !== req.utilisateur.id) {
      return res.status(403).json({ erreur: 'Vous ne pouvez modifier que vos propres annonces.' });
    }

    const {
      titre, description, type, zone_id, adresse,
      prix_nuit, chambres, salles_bain, capacite,
      surface_m2, equipements, images, disponible,
    } = req.body;

    const { rows } = await query(`
      UPDATE locations SET
        titre       = COALESCE($1, titre),
        description = COALESCE($2, description),
        type        = COALESCE($3, type),
        zone_id     = COALESCE($4, zone_id),
        adresse     = COALESCE($5, adresse),
        prix_nuit   = COALESCE($6, prix_nuit),
        chambres    = COALESCE($7, chambres),
        salles_bain = COALESCE($8, salles_bain),
        capacite    = COALESCE($9, capacite),
        surface_m2  = COALESCE($10, surface_m2),
        equipements = COALESCE($11, equipements),
        images      = COALESCE($12, images),
        disponible  = COALESCE($13, disponible),
        modifie_le  = NOW()
      WHERE id = $14
      RETURNING *
    `, [
      titre, description, type, zone_id, adresse,
      prix_nuit, chambres, salles_bain, capacite, surface_m2,
      equipements ? JSON.stringify(equipements) : null,
      images ? JSON.stringify(images) : null,
      disponible, req.params.id,
    ]);

    res.json({ message: 'Location mise à jour.', donnees: rows[0] });
  } catch (err) {
    console.error('PUT /locations/:id:', err);
    res.status(500).json({ erreur: 'Erreur lors de la mise à jour.' });
  }
});

// ════════════════════════════════════════
// DELETE /api/locations/:id
// ════════════════════════════════════════
router.delete('/:id', verifierToken, estPartenaire, [
  param('id').isUUID(),
], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur: 'ID invalide.' });

  try {
    const { rows } = await query(
      'SELECT partenaire_id FROM locations WHERE id = $1',
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ erreur: 'Location introuvable.' });
    if (req.utilisateur.role !== 'admin' && rows[0].partenaire_id !== req.utilisateur.id) {
      return res.status(403).json({ erreur: 'Action non autorisée.' });
    }

    await query('DELETE FROM locations WHERE id = $1', [req.params.id]);
    res.json({ message: 'Location supprimée avec succès.' });
  } catch (err) {
    console.error('DELETE /locations/:id:', err);
    res.status(500).json({ erreur: 'Erreur lors de la suppression.' });
  }
});

module.exports = router;
