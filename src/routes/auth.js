// src/routes/auth.js
// Register / Login / Profil / Déconnexion
const express   = require('express');
const bcrypt    = require('bcryptjs');
const jwt       = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { query } = require('../config/db');
const { verifierToken } = require('../middleware/auth');

const router = express.Router();

// ── Utilitaire : génère un token JWT
const genererToken = (utilisateur) =>
  jwt.sign(
    { id: utilisateur.id, role: utilisateur.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

// ── Utilitaire : formate la réponse utilisateur (sans mot de passe)
const formatUtilisateur = (u) => ({
  id:        u.id,
  nom:       u.nom,
  email:     u.email,
  role:      u.role,
  telephone: u.telephone,
  langue:    u.langue,
  cree_le:   u.cree_le,
});

// ════════════════════════════════════════
// POST /api/auth/inscription
// ════════════════════════════════════════
router.post('/inscription', [
  body('nom').trim().notEmpty().withMessage('Le nom est requis.').isLength({ max: 100 }),
  body('email').isEmail().normalizeEmail().withMessage('Email invalide.'),
  body('mot_de_passe')
    .isLength({ min: 8 }).withMessage('Mot de passe : 8 caractères minimum.')
    .matches(/[A-Z]/).withMessage('Mot de passe : au moins une majuscule.')
    .matches(/[0-9]/).withMessage('Mot de passe : au moins un chiffre.'),
  body('telephone').optional().isMobilePhone().withMessage('Numéro de téléphone invalide.'),
], async (req, res) => {
  // Validation
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) {
    return res.status(422).json({ erreurs: erreurs.array() });
  }

  const { nom, email, mot_de_passe, telephone, langue = 'fr' } = req.body;

  try {
    // Vérifie si l'email existe déjà
    const existant = await query('SELECT id FROM utilisateurs WHERE email = $1', [email]);
    if (existant.rows.length) {
      return res.status(409).json({ erreur: 'Cet email est déjà utilisé.' });
    }

    // Hash du mot de passe (coût 12)
    const hash = await bcrypt.hash(mot_de_passe, 12);

    // Insertion en base
    const { rows } = await query(`
      INSERT INTO utilisateurs (nom, email, mot_de_passe, telephone, langue)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, nom, email, role, telephone, langue, cree_le
    `, [nom, email, hash, telephone || null, langue]);

    const utilisateur = rows[0];
    const token = genererToken(utilisateur);

    res.status(201).json({
      message: 'Compte créé avec succès. Bienvenue sur VisitDjerba !',
      token,
      utilisateur: formatUtilisateur(utilisateur),
    });
  } catch (err) {
    console.error('Erreur inscription:', err);
    res.status(500).json({ erreur: 'Erreur lors de la création du compte.' });
  }
});

// ════════════════════════════════════════
// POST /api/auth/connexion
// ════════════════════════════════════════
router.post('/connexion', [
  body('email').isEmail().normalizeEmail().withMessage('Email invalide.'),
  body('mot_de_passe').notEmpty().withMessage('Mot de passe requis.'),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) {
    return res.status(422).json({ erreurs: erreurs.array() });
  }

  const { email, mot_de_passe } = req.body;

  try {
    // Récupère l'utilisateur
    const { rows } = await query(
      'SELECT * FROM utilisateurs WHERE email = $1',
      [email]
    );

    // Même message d'erreur email et mot de passe (évite l'énumération)
    const erreurGenerique = { erreur: 'Email ou mot de passe incorrect.' };

    if (!rows.length) return res.status(401).json(erreurGenerique);

    const utilisateur = rows[0];
    if (!utilisateur.actif) {
      return res.status(403).json({ erreur: 'Compte désactivé. Contactez le support.' });
    }

    // Vérifie le mot de passe
    const valide = await bcrypt.compare(mot_de_passe, utilisateur.mot_de_passe);
    if (!valide) return res.status(401).json(erreurGenerique);

    const token = genererToken(utilisateur);

    res.json({
      message: `Bienvenue, ${utilisateur.nom} !`,
      token,
      utilisateur: formatUtilisateur(utilisateur),
    });
  } catch (err) {
    console.error('Erreur connexion:', err);
    res.status(500).json({ erreur: 'Erreur lors de la connexion.' });
  }
});

// ════════════════════════════════════════
// GET /api/auth/moi  (route protégée)
// ════════════════════════════════════════
router.get('/moi', verifierToken, async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT id, nom, email, role, telephone, langue, avatar_url, cree_le FROM utilisateurs WHERE id = $1',
      [req.utilisateur.id]
    );
    if (!rows.length) return res.status(404).json({ erreur: 'Utilisateur introuvable.' });
    res.json({ utilisateur: rows[0] });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur lors de la récupération du profil.' });
  }
});

// ════════════════════════════════════════
// PATCH /api/auth/moi  — Modifier son profil
// ════════════════════════════════════════
router.patch('/moi', verifierToken, [
  body('nom').optional().trim().notEmpty().isLength({ max: 100 }),
  body('telephone').optional().isMobilePhone(),
  body('langue').optional().isIn(['fr', 'ar', 'en']),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const { nom, telephone, langue } = req.body;

  try {
    const { rows } = await query(`
      UPDATE utilisateurs
      SET
        nom        = COALESCE($1, nom),
        telephone  = COALESCE($2, telephone),
        langue     = COALESCE($3, langue),
        modifie_le = NOW()
      WHERE id = $4
      RETURNING id, nom, email, role, telephone, langue
    `, [nom, telephone, langue, req.utilisateur.id]);

    res.json({ message: 'Profil mis à jour.', utilisateur: rows[0] });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur lors de la mise à jour.' });
  }
});

// ════════════════════════════════════════
// POST /api/auth/changer-mot-de-passe
// ════════════════════════════════════════
router.post('/changer-mot-de-passe', verifierToken, [
  body('ancien_mot_de_passe').notEmpty(),
  body('nouveau_mot_de_passe')
    .isLength({ min: 8 })
    .matches(/[A-Z]/)
    .matches(/[0-9]/),
], async (req, res) => {
  const erreurs = validationResult(req);
  if (!erreurs.isEmpty()) return res.status(422).json({ erreurs: erreurs.array() });

  const { ancien_mot_de_passe, nouveau_mot_de_passe } = req.body;

  try {
    const { rows } = await query(
      'SELECT mot_de_passe FROM utilisateurs WHERE id = $1',
      [req.utilisateur.id]
    );
    const valide = await bcrypt.compare(ancien_mot_de_passe, rows[0].mot_de_passe);
    if (!valide) return res.status(401).json({ erreur: 'Ancien mot de passe incorrect.' });

    const hash = await bcrypt.hash(nouveau_mot_de_passe, 12);
    await query(
      'UPDATE utilisateurs SET mot_de_passe = $1, modifie_le = NOW() WHERE id = $2',
      [hash, req.utilisateur.id]
    );
    res.json({ message: 'Mot de passe changé avec succès.' });
  } catch (err) {
    res.status(500).json({ erreur: 'Erreur lors du changement de mot de passe.' });
  }
});

module.exports = router;
