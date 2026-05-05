-- ============================================================
-- VISITDJERBA — Schéma de base de données PostgreSQL
-- Exécuter : psql -U postgres -d visitdjerba -f schema.sql
-- ============================================================

-- Extension UUID
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ─────────────────────────────────────
-- TABLE : utilisateurs
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS utilisateurs (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nom           VARCHAR(100) NOT NULL,
  email         VARCHAR(255) UNIQUE NOT NULL,
  mot_de_passe  VARCHAR(255) NOT NULL,
  role          VARCHAR(20) DEFAULT 'visiteur' CHECK (role IN ('visiteur','partenaire','admin')),
  avatar_url    TEXT,
  telephone     VARCHAR(20),
  langue        VARCHAR(5) DEFAULT 'fr',
  actif         BOOLEAN DEFAULT TRUE,
  cree_le       TIMESTAMP DEFAULT NOW(),
  modifie_le    TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- TABLE : zones (quartiers de Djerba)
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS zones (
  id    SERIAL PRIMARY KEY,
  nom   VARCHAR(100) UNIQUE NOT NULL,
  slug  VARCHAR(100) UNIQUE NOT NULL,
  lat   DECIMAL(9,6),
  lng   DECIMAL(9,6)
);

-- Données initiales des zones
INSERT INTO zones (nom, slug, lat, lng) VALUES
  ('Houmt Souk',   'houmt-souk',   33.8756, 10.8572),
  ('Midoun',       'midoun',       33.7949, 11.0027),
  ('Sidi Mahrez',  'sidi-mahrez',  33.8511, 10.7628),
  ('Aghir',        'aghir',        33.7271, 10.9516),
  ('El Kantara',   'el-kantara',   33.7040, 10.9690),
  ('Erriadh',      'erriadh',      33.8219, 10.9027)
ON CONFLICT (slug) DO NOTHING;

-- ─────────────────────────────────────
-- TABLE : locations (locations vacances)
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS locations (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  titre         VARCHAR(255) NOT NULL,
  description   TEXT,
  type          VARCHAR(50) CHECK (type IN ('villa','appartement','riad','bungalow','studio','penthouse')),
  zone_id       INTEGER REFERENCES zones(id),
  adresse       TEXT,
  lat           DECIMAL(9,6),
  lng           DECIMAL(9,6),
  prix_nuit     DECIMAL(10,2) NOT NULL,
  devise        VARCHAR(3) DEFAULT 'TND',
  chambres      INTEGER DEFAULT 1,
  salles_bain   INTEGER DEFAULT 1,
  capacite      INTEGER DEFAULT 2,
  surface_m2    INTEGER,
  equipements   JSONB DEFAULT '[]',    -- ["piscine","wifi","parking","clim"]
  images        JSONB DEFAULT '[]',    -- URLs des photos
  source        VARCHAR(50) DEFAULT 'local' CHECK (source IN ('airbnb','booking','local','autre')),
  source_url    TEXT,
  note_moyenne  DECIMAL(3,1) DEFAULT 0,
  nb_avis       INTEGER DEFAULT 0,
  disponible    BOOLEAN DEFAULT TRUE,
  partenaire_id UUID REFERENCES utilisateurs(id),
  cree_le       TIMESTAMP DEFAULT NOW(),
  modifie_le    TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- TABLE : immobilier
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS immobilier (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  titre         VARCHAR(255) NOT NULL,
  description   TEXT,
  type          VARCHAR(50) CHECK (type IN ('villa','appartement','terrain','local_commercial','riad','projet_neuf')),
  transaction   VARCHAR(20) CHECK (transaction IN ('vente','location_longue_duree')),
  zone_id       INTEGER REFERENCES zones(id),
  adresse       TEXT,
  lat           DECIMAL(9,6),
  lng           DECIMAL(9,6),
  prix          DECIMAL(12,2) NOT NULL,
  devise        VARCHAR(3) DEFAULT 'TND',
  surface_m2    INTEGER,
  chambres      INTEGER,
  salles_bain   INTEGER,
  etage         INTEGER,
  annee_construction INTEGER,
  caracteristiques JSONB DEFAULT '[]',
  images        JSONB DEFAULT '[]',
  reference     VARCHAR(50) UNIQUE,
  statut        VARCHAR(20) DEFAULT 'disponible' CHECK (statut IN ('disponible','vendu','loue','reserve')),
  partenaire_id UUID REFERENCES utilisateurs(id),
  cree_le       TIMESTAMP DEFAULT NOW(),
  modifie_le    TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- TABLE : activites
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS activites (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  titre           VARCHAR(255) NOT NULL,
  description     TEXT,
  categorie       VARCHAR(50) CHECK (categorie IN ('nautique','culture','nature','gastronomie','sport','famille','nuit')),
  zone_id         INTEGER REFERENCES zones(id),
  duree_minutes   INTEGER,
  prix_adulte     DECIMAL(8,2),
  prix_enfant     DECIMAL(8,2),
  devise          VARCHAR(3) DEFAULT 'TND',
  capacite_max    INTEGER,
  age_minimum     INTEGER DEFAULT 0,
  inclus          JSONB DEFAULT '[]',   -- ["guide","transport","repas"]
  non_inclus      JSONB DEFAULT '[]',
  images          JSONB DEFAULT '[]',
  point_rdv       TEXT,
  lat             DECIMAL(9,6),
  lng             DECIMAL(9,6),
  note_moyenne    DECIMAL(3,1) DEFAULT 0,
  nb_avis         INTEGER DEFAULT 0,
  actif           BOOLEAN DEFAULT TRUE,
  partenaire_id   UUID REFERENCES utilisateurs(id),
  cree_le         TIMESTAMP DEFAULT NOW(),
  modifie_le      TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- TABLE : transport
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS transport (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  titre         VARCHAR(255) NOT NULL,
  description   TEXT,
  type          VARCHAR(50) CHECK (type IN ('voiture','scooter','velo','taxi','bateau','navette','quad')),
  marque_modele VARCHAR(100),
  prix_jour     DECIMAL(8,2),
  prix_trajet   DECIMAL(8,2),
  devise        VARCHAR(3) DEFAULT 'TND',
  caution       DECIMAL(8,2),
  permis_requis BOOLEAN DEFAULT FALSE,
  capacite      INTEGER DEFAULT 1,
  images        JSONB DEFAULT '[]',
  disponible    BOOLEAN DEFAULT TRUE,
  partenaire_id UUID REFERENCES utilisateurs(id),
  cree_le       TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- TABLE : reservations
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS reservations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  utilisateur_id  UUID REFERENCES utilisateurs(id),
  type_ressource  VARCHAR(20) CHECK (type_ressource IN ('location','activite','transport')),
  ressource_id    UUID NOT NULL,
  date_debut      DATE NOT NULL,
  date_fin        DATE,
  nb_personnes    INTEGER DEFAULT 1,
  prix_total      DECIMAL(10,2),
  devise          VARCHAR(3) DEFAULT 'TND',
  statut          VARCHAR(20) DEFAULT 'en_attente' CHECK (statut IN ('en_attente','confirmee','annulee','terminee')),
  notes           TEXT,
  paiement_statut VARCHAR(20) DEFAULT 'non_paye' CHECK (paiement_statut IN ('non_paye','paye','rembourse')),
  paiement_ref    VARCHAR(100),
  cree_le         TIMESTAMP DEFAULT NOW(),
  modifie_le      TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- TABLE : avis
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS avis (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  utilisateur_id  UUID REFERENCES utilisateurs(id),
  type_ressource  VARCHAR(20) CHECK (type_ressource IN ('location','activite','transport')),
  ressource_id    UUID NOT NULL,
  note            INTEGER CHECK (note BETWEEN 1 AND 5),
  titre           VARCHAR(255),
  commentaire     TEXT,
  pays_origine    VARCHAR(100),
  valide          BOOLEAN DEFAULT FALSE,
  cree_le         TIMESTAMP DEFAULT NOW()
);

-- ─────────────────────────────────────
-- INDEX pour les performances
-- ─────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_locations_zone    ON locations(zone_id);
CREATE INDEX IF NOT EXISTS idx_locations_type    ON locations(type);
CREATE INDEX IF NOT EXISTS idx_locations_prix    ON locations(prix_nuit);
CREATE INDEX IF NOT EXISTS idx_activites_cat     ON activites(categorie);
CREATE INDEX IF NOT EXISTS idx_avis_ressource    ON avis(ressource_id, type_ressource);
CREATE INDEX IF NOT EXISTS idx_reservations_user ON reservations(utilisateur_id);
CREATE INDEX IF NOT EXISTS idx_immobilier_type   ON immobilier(type, transaction);

-- ─────────────────────────────────────
-- DONNÉES DE TEST (optionnel)
-- ─────────────────────────────────────
INSERT INTO activites (titre, description, categorie, prix_adulte, prix_enfant, duree_minutes) VALUES
  ('Plongée sous-marine', 'Découverte des fonds marins avec guide certifié PADI', 'nautique', 85, 50, 180),
  ('Balade à dos de chameau', 'Traversée des dunes au coucher du soleil', 'nature', 55, 30, 120),
  ('Visite guidée Houmt Souk', 'Médina, marchés et synagogue El Ghriba', 'culture', 40, 20, 150),
  ('Excursion en bateau', 'Tour de l''île avec baignade et déjeuner à bord', 'nautique', 120, 70, 480),
  ('Atelier poterie berbère', 'Cours avec artisan local, repartez avec votre création', 'culture', 60, 40, 120)
ON CONFLICT DO NOTHING;

SELECT 'Base de données VisitDjerba initialisée avec succès ✅' AS message;
