// src/routes/avis.js
const express = require('express');
const { body, param, validationResult } = require('express-validator');
const { query } = require('../config/db');
const { verifierToken } = require('../middleware/auth');

const router = express.Router();

// POST /api/avis  — Laisser un avis
router.post('/', verifierToken, [
  body('type_ressource').isIn(['location','activite','transport']),
  body('ressource_id').isUUID(),
  body('note').isInt({ min: 1, max: 5 }),
  body('commentaire').optional().trim().isLength({ max: 1000 }),
  body('titre').optional().trim().isLength({ max: 255 }),
  body('pays_origine').optional().trim().isLength({ max: 100 }),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const { type_ressource, ressource_id, note, commentaire, titre, pays_origine } = req.body;

  try {
    // Un seul avis par utilisateur par ressource
    const existant = await query(
      'SELECT id FROM avis WHERE utilisateur_id = $1 AND ressource_id = $2',
      [req.utilisateur.id, ressource_id]
    );
    if (existant.rows.length) {
      return res.status(409).json({ erreur: 'Vous avez déjà laissé un avis pour cette annonce.' });
    }

    const { rows } = await query(`
      INSERT INTO avis (utilisateur_id, type_ressource, ressource_id, note, titre, commentaire, pays_origine)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, note, commentaire, cree_le
    `, [req.utilisateur.id, type_ressource, ressource_id, note, titre, commentaire, pays_origine]);

    // Recalcule la note moyenne sur la ressource
    const table = type_ressource === 'location' ? 'locations'
                : type_ressource === 'activite'  ? 'activites'
                : 'transport';
    await query(`
      UPDATE ${table} SET
        note_moyenne = (SELECT AVG(note) FROM avis WHERE ressource_id = $1 AND valide = true),
        nb_avis      = (SELECT COUNT(*) FROM avis WHERE ressource_id = $1 AND valide = true)
      WHERE id = $1
    `, [ressource_id]);

    res.status(201).json({
      message: 'Avis soumis. Il sera publié après validation.',
      donnees: rows[0],
    });
  } catch (err) {
    console.error('POST /avis:', err);
    res.status(500).json({ erreur: 'Erreur lors de la soumission.' });
  }
});

// GET /api/avis/:ressource_id — Avis d'une ressource
router.get('/:ressource_id', [param('ressource_id').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ erreur: 'ID invalide.' });
  try {
    const { rows } = await query(`
      SELECT a.note, a.titre, a.commentaire, a.pays_origine, a.cree_le,
             u.nom AS auteur
      FROM avis a LEFT JOIN utilisateurs u ON u.id = a.utilisateur_id
      WHERE a.ressource_id = $1 AND a.valide = true
      ORDER BY a.cree_le DESC LIMIT 20
    `, [req.params.ressource_id]);
    res.json({ donnees: rows });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur récupération avis.' });
  }
});

module.exports = router;
