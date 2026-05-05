// src/server.js
// Point d'entrée principal du serveur VisitDjerba
require('dotenv').config();
const express      = require('express');
const helmet       = require('helmet');
const cors         = require('cors');
const morgan       = require('morgan');
const rateLimit    = require('express-rate-limit');
const { query }    = require('./config/db');

// Import des routes
const authRoutes       = require('./routes/auth');
const locationsRoutes  = require('./routes/locations');
const activitesRoutes  = require('./routes/activites');
const transportRoutes  = require('./routes/transport');
const searchRoutes     = require('./routes/search');
const avisRoutes       = require('./routes/avis');
const reservationsRoutes = require('./routes/reservations');

const app  = express();
const PORT = process.env.PORT || 3000;

// ══════════════════════════════════════════
// MIDDLEWARES DE SÉCURITÉ
// ══════════════════════════════════════════

// Helmet — sécurise les en-têtes HTTP
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// CORS — domaines autorisés
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5500').split(',');
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS bloqué pour l'origine : ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting global — 100 requêtes/15min par IP
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { erreur: 'Trop de requêtes. Réessayez dans 15 minutes.' },
}));

// Rate limiting strict pour l'auth — 10 tentatives/15min
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { erreur: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' },
});

// Body parser JSON
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logger HTTP (désactivé en test)
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// ══════════════════════════════════════════
// ROUTES
// ══════════════════════════════════════════

// Santé du serveur
app.get('/health', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({
      statut: 'ok',
      version: '1.0.0',
      db: 'connectée',
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({ statut: 'erreur', db: 'déconnectée' });
  }
});

// Routes API
app.use('/api/auth',       authLimiter, authRoutes);
app.use('/api/locations',  locationsRoutes);
app.use('/api/activites',  activitesRoutes);
app.use('/api/transport',  transportRoutes);
app.use('/api/recherche',  searchRoutes);
app.use('/api/avis',       avisRoutes);
app.use('/api/reservations', reservationsRoutes);
app.use('/api/paiements',    reservationsRoutes); // webhooks

// Route 404
app.use((req, res) => {
  res.status(404).json({ erreur: `Route introuvable : ${req.method} ${req.originalUrl}` });
});

// Gestionnaire d'erreurs global
app.use((err, req, res, next) => {
  console.error('Erreur serveur:', err.message);
  const status = err.status || 500;
  res.status(status).json({
    erreur: process.env.NODE_ENV === 'production'
      ? 'Une erreur interne est survenue.'
      : err.message,
  });
});

// ══════════════════════════════════════════
// DÉMARRAGE
// ══════════════════════════════════════════
app.listen(PORT, () => {
  console.log(`\n🚀 Serveur VisitDjerba démarré`);
  console.log(`   → http://localhost:${PORT}`);
  console.log(`   → Environnement : ${process.env.NODE_ENV || 'development'}`);
  console.log(`   → Base de données : ${process.env.DB_NAME}\n`);
});

module.exports = app;
