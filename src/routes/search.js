// src/routes/search.js
// Recherche globale sur toutes les ressources
const express = require('express');
const { query: qv, validationResult } = require('express-validator');
const { query } = require('../config/db');

const router = express.Router();

// ════════════════════════════════════════
// GET /api/recherche?q=...&type=...
// Recherche plein texte multi-ressources
// ════════════════════════════════════════
router.get('/', [
  qv('q').optional().trim().isLength({ min: 2, max: 100 }),
  qv('type').optional().isIn(['locations','activites','transport','immobilier','tout']),
  qv('zone').optional().isInt(),
  qv('prix_min').optional().isFloat({ min: 0 }),
  qv('prix_max').optional().isFloat({ min: 0 }),
  qv('page').optional().isInt({ min: 1 }),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const { q = '', type = 'tout', zone, prix_min, prix_max, page = 1 } = req.query;
  const terme = `%${q.toLowerCase()}%`;
  const resultats = {};

  try {
    // ── Locations
    if (['tout', 'locations'].includes(type)) {
      const params = [terme];
      let sql = `
        SELECT 'location' AS ressource_type, l.id, l.titre, l.type,
               l.prix_nuit AS prix, l.devise, l.images, l.note_moyenne,
               z.nom AS zone_nom
        FROM locations l LEFT JOIN zones z ON z.id = l.zone_id
        WHERE l.disponible = true
          AND (LOWER(l.titre) LIKE $1 OR LOWER(l.description) LIKE $1)
      `;
      if (zone)     { params.push(zone);     sql += ` AND l.zone_id = $${params.length}`; }
      if (prix_min) { params.push(prix_min); sql += ` AND l.prix_nuit >= $${params.length}`; }
      if (prix_max) { params.push(prix_max); sql += ` AND l.prix_nuit <= $${params.length}`; }
      sql += ' ORDER BY l.note_moyenne DESC LIMIT 6';
      const { rows } = await query(sql, params);
      resultats.locations = rows;
    }

    // ── Activités
    if (['tout', 'activites'].includes(type)) {
      const params = [terme];
      let sql = `
        SELECT 'activite' AS ressource_type, a.id, a.titre, a.categorie,
               a.prix_adulte AS prix, a.devise, a.images, a.note_moyenne,
               z.nom AS zone_nom
        FROM activites a LEFT JOIN zones z ON z.id = a.zone_id
        WHERE a.actif = true
          AND (LOWER(a.titre) LIKE $1 OR LOWER(a.description) LIKE $1)
      `;
      if (zone)     { params.push(zone);     sql += ` AND a.zone_id = $${params.length}`; }
      if (prix_max) { params.push(prix_max); sql += ` AND a.prix_adulte <= $${params.length}`; }
      sql += ' ORDER BY a.note_moyenne DESC LIMIT 6';
      const { rows } = await query(sql, params);
      resultats.activites = rows;
    }

    // ── Transport
    if (['tout', 'transport'].includes(type)) {
      const { rows } = await query(`
        SELECT 'transport' AS ressource_type, id, titre, type,
               prix_jour AS prix, devise, images
        FROM transport
        WHERE disponible = true
          AND (LOWER(titre) LIKE $1 OR LOWER(description) LIKE $1)
        ORDER BY prix_jour ASC LIMIT 4
      `, [terme]);
      resultats.transport = rows;
    }

    // Total résultats
    const total = Object.values(resultats).reduce((acc, arr) => acc + arr.length, 0);

    res.json({
      terme: q,
      total,
      resultats,
    });
  } catch (err) {
    console.error('GET /recherche:', err);
    res.status(500).json({ erreur: 'Erreur lors de la recherche.' });
  }
});

// ════════════════════════════════════════
// GET /api/recherche/suggestions?q=...
// Autocomplétion rapide (5 résultats max)
// ════════════════════════════════════════
router.get('/suggestions', [
  qv('q').trim().isLength({ min: 2, max: 50 }),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const terme = `%${req.query.q.toLowerCase()}%`;

  try {
    const { rows: locs } = await query(
      `SELECT id, titre, 'location' AS type FROM locations
       WHERE disponible = true AND LOWER(titre) LIKE $1 LIMIT 3`, [terme]
    );
    const { rows: acts } = await query(
      `SELECT id, titre, 'activite' AS type FROM activites
       WHERE actif = true AND LOWER(titre) LIKE $1 LIMIT 3`, [terme]
    );
    const { rows: zones } = await query(
      `SELECT id, nom AS titre, 'zone' AS type FROM zones
       WHERE LOWER(nom) LIKE $1 LIMIT 2`, [terme]
    );

    res.json({ suggestions: [...zones, ...locs, ...acts].slice(0, 8) });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur suggestions.' });
  }
});

module.exports = router;
