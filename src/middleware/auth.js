// src/middleware/auth.js
// Vérifie le token JWT sur les routes protégées
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');

// ── Vérifie que le token JWT est valide
const verifierToken = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ erreur: 'Token manquant ou invalide.' });
    }

    const token = header.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Vérifie que l'utilisateur existe toujours en base
    const { rows } = await query(
      'SELECT id, nom, email, role, actif FROM utilisateurs WHERE id = $1',
      [decoded.id]
    );
    if (!rows.length || !rows[0].actif) {
      return res.status(401).json({ erreur: 'Utilisateur introuvable ou désactivé.' });
    }

    req.utilisateur = rows[0];
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ erreur: 'Session expirée. Reconnectez-vous.' });
    }
    return res.status(401).json({ erreur: 'Token invalide.' });
  }
};

// ── Vérifie qu'il est admin
const estAdmin = (req, res, next) => {
  if (req.utilisateur?.role !== 'admin') {
    return res.status(403).json({ erreur: 'Accès réservé aux administrateurs.' });
  }
  next();
};

// ── Vérifie qu'il est partenaire ou admin
const estPartenaire = (req, res, next) => {
  const roles = ['partenaire', 'admin'];
  if (!roles.includes(req.utilisateur?.role)) {
    return res.status(403).json({ erreur: 'Accès réservé aux partenaires.' });
  }
  next();
};

// ── Optionnel : décode le token s'il existe, sans bloquer
const tokenOptionnel = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const token = header.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const { rows } = await query(
        'SELECT id, nom, email, role FROM utilisateurs WHERE id = $1 AND actif = true',
        [decoded.id]
      );
      if (rows.length) req.utilisateur = rows[0];
    }
  } catch { /* token absent ou invalide — on continue */ }
  next();
};

module.exports = { verifierToken, estAdmin, estPartenaire, tokenOptionnel };
