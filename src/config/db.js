// src/config/db.js
// Connexion à la base de données PostgreSQL via Pool de connexions
const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host:     process.env.DB_HOST     || 'localhost',
  port:     parseInt(process.env.DB_PORT) || 5432,
  database: process.env.DB_NAME     || 'visitdjerba',
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || '',
  // En production : max 20 connexions simultanées
  max: process.env.NODE_ENV === 'production' ? 20 : 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Test de connexion au démarrage
pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ Erreur connexion PostgreSQL:', err.message);
    console.error('   Vérifiez votre fichier .env et que PostgreSQL est démarré.');
  } else {
    console.log('✅ PostgreSQL connecté avec succès');
    release();
  }
});

// Fonction utilitaire pour exécuter une requête
const query = (text, params) => pool.query(text, params);

module.exports = { pool, query };
