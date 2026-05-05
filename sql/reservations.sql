-- ============================================================
-- VISITDJERBA — Extension schéma : Réservations & Paiements
-- Ajouter à sql/schema.sql ou exécuter séparément :
-- psql -U postgres -d visitdjerba -f sql/reservations.sql
-- ============================================================

-- ─────────────────────────────────────
-- TABLE : reservations (version complète)
-- ─────────────────────────────────────
DROP TABLE IF EXISTS reservations CASCADE;
CREATE TABLE reservations (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reference        VARCHAR(20) UNIQUE NOT NULL,  -- ex: VD-2026-00142
  utilisateur_id   UUID REFERENCES utilisateurs(id) ON DELETE SET NULL,

  -- Ressource réservée
  type_ressource   VARCHAR(20) NOT NULL CHECK (type_ressource IN ('location','activite','transport')),
  ressource_id     UUID NOT NULL,
  ressource_titre  VARCHAR(255),   -- copié au moment de la réservation

  -- Dates
  date_debut       DATE NOT NULL,
  date_fin         DATE,           -- NULL pour activités ponctuelles
  nb_nuits         INTEGER GENERATED ALWAYS AS (
    CASE WHEN date_fin IS NOT NULL THEN (date_fin - date_debut) ELSE 1 END
  ) STORED,

  -- Personnes
  nb_adultes       INTEGER DEFAULT 1,
  nb_enfants       INTEGER DEFAULT 0,

  -- Contact (peut différer du compte)
  contact_nom      VARCHAR(100),
  contact_email    VARCHAR(255),
  contact_tel      VARCHAR(20),

  -- Prix
  prix_unitaire    DECIMAL(10,2) NOT NULL,
  prix_total       DECIMAL(10,2) NOT NULL,
  devise           VARCHAR(3) DEFAULT 'TND',

  -- Statut réservation
  statut           VARCHAR(20) DEFAULT 'en_attente'
                   CHECK (statut IN ('en_attente','confirmee','annulee','terminee','remboursee')),

  -- Paiement
  paiement_statut  VARCHAR(20) DEFAULT 'non_paye'
                   CHECK (paiement_statut IN ('non_paye','en_cours','paye','rembourse','echec')),
  paiement_methode VARCHAR(20) CHECK (paiement_methode IN ('konnect','stripe','virement','especes',NULL)),
  paiement_ref     VARCHAR(200),   -- référence Konnect ou Stripe payment_intent_id
  paiement_date    TIMESTAMP,

  -- Notes
  notes_client     TEXT,
  notes_admin      TEXT,

  -- Annulation
  annulation_raison TEXT,
  annulation_date   TIMESTAMP,

  cree_le          TIMESTAMP DEFAULT NOW(),
  modifie_le       TIMESTAMP DEFAULT NOW()
);

-- Index
CREATE INDEX idx_resa_user        ON reservations(utilisateur_id);
CREATE INDEX idx_resa_ressource   ON reservations(ressource_id, type_ressource);
CREATE INDEX idx_resa_statut      ON reservations(statut);
CREATE INDEX idx_resa_paiement    ON reservations(paiement_statut);
CREATE INDEX idx_resa_dates       ON reservations(date_debut, date_fin);

-- ─────────────────────────────────────
-- FONCTION : générer la référence
-- ─────────────────────────────────────
CREATE OR REPLACE FUNCTION generer_reference()
RETURNS TRIGGER AS $$
BEGIN
  NEW.reference := 'VD-' || TO_CHAR(NOW(), 'YYYY') || '-'
    || LPAD(nextval('seq_reservation')::TEXT, 5, '0');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE SEQUENCE IF NOT EXISTS seq_reservation START 1;

CREATE TRIGGER trg_reference
  BEFORE INSERT ON reservations
  FOR EACH ROW EXECUTE FUNCTION generer_reference();

-- ─────────────────────────────────────
-- TABLE : disponibilites
-- Bloque les dates déjà réservées
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS disponibilites (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ressource_id UUID NOT NULL,
  type_ressource VARCHAR(20) NOT NULL,
  date_debut   DATE NOT NULL,
  date_fin     DATE NOT NULL,
  reservation_id UUID REFERENCES reservations(id) ON DELETE CASCADE,
  bloque       BOOLEAN DEFAULT TRUE
);

CREATE INDEX idx_dispo_ressource ON disponibilites(ressource_id, date_debut, date_fin);

-- ─────────────────────────────────────
-- TABLE : paiements_log
-- Historique complet des transactions
-- ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS paiements_log (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reservation_id UUID REFERENCES reservations(id),
  methode        VARCHAR(20),
  montant        DECIMAL(10,2),
  devise         VARCHAR(3) DEFAULT 'TND',
  statut         VARCHAR(20),   -- initiated, success, failed, refunded
  provider_ref   VARCHAR(200),  -- ID transaction chez Konnect/Stripe
  provider_data  JSONB,         -- réponse complète du provider
  ip_client      INET,
  cree_le        TIMESTAMP DEFAULT NOW()
);

SELECT 'Schéma réservations créé ✅' AS message;
