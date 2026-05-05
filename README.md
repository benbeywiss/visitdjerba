# VisitDjerba — Backend API

## Stack technique
- **Runtime** : Node.js 18+
- **Framework** : Express.js
- **Base de données** : PostgreSQL 15+
- **Auth** : JWT (jsonwebtoken + bcryptjs)
- **Sécurité** : Helmet, CORS, express-rate-limit

---

## Installation

### 1. Prérequis
```bash
node --version   # 18+
psql --version   # 15+
```

### 2. Cloner et installer
```bash
cd visitdjerba-backend
npm install
```

### 3. Configurer l'environnement
```bash
cp .env.example .env
# Éditer .env avec vos valeurs (DB_PASSWORD, JWT_SECRET...)
```

### 4. Créer la base de données
```bash
psql -U postgres -c "CREATE DATABASE visitdjerba;"
psql -U postgres -d visitdjerba -f sql/schema.sql
```

### 5. Démarrer le serveur
```bash
npm run dev     # Développement (avec rechargement auto)
npm start       # Production
```

---

## Endpoints API

### Auth — `/api/auth`
| Méthode | Route | Description | Auth |
|---------|-------|-------------|------|
| POST | `/inscription` | Créer un compte | ✗ |
| POST | `/connexion` | Se connecter | ✗ |
| GET | `/moi` | Mon profil | ✓ |
| PATCH | `/moi` | Modifier mon profil | ✓ |
| POST | `/changer-mot-de-passe` | Changer le MDP | ✓ |

### Locations — `/api/locations`
| Méthode | Route | Description | Auth |
|---------|-------|-------------|------|
| GET | `/` | Liste (filtres : zone, type, prix_min, prix_max, chambres, source, tri) | ✗ |
| GET | `/:id` | Détail + avis | ✗ |
| POST | `/` | Créer une annonce | Partenaire |
| PUT | `/:id` | Modifier | Partenaire |
| DELETE | `/:id` | Supprimer | Partenaire |

### Activités — `/api/activites`
| Méthode | Route | Description | Auth |
|---------|-------|-------------|------|
| GET | `/` | Liste (filtres : categorie, zone, prix_max) | ✗ |
| GET | `/:id` | Détail + avis | ✗ |
| POST | `/` | Créer | Partenaire |
| DELETE | `/:id` | Désactiver | Partenaire |

### Transport — `/api/transport`
| Méthode | Route | Description | Auth |
|---------|-------|-------------|------|
| GET | `/` | Liste (filtre : type) | ✗ |
| GET | `/:id` | Détail | ✗ |
| POST | `/` | Créer | Partenaire |

### Recherche — `/api/recherche`
| Méthode | Route | Description | Auth |
|---------|-------|-------------|------|
| GET | `/?q=plage&type=tout` | Recherche globale | ✗ |
| GET | `/suggestions?q=pl` | Autocomplétion | ✗ |

### Avis — `/api/avis`
| Méthode | Route | Description | Auth |
|---------|-------|-------------|------|
| POST | `/` | Laisser un avis | ✓ |
| GET | `/:ressource_id` | Avis d'une ressource | ✗ |

---

## Exemples d'utilisation

### Inscription
```bash
curl -X POST http://localhost:3000/api/auth/inscription \
  -H "Content-Type: application/json" \
  -d '{"nom":"Ahmed Ben Ali","email":"ahmed@test.tn","mot_de_passe":"Secret123"}'
```

### Connexion
```bash
curl -X POST http://localhost:3000/api/auth/connexion \
  -H "Content-Type: application/json" \
  -d '{"email":"ahmed@test.tn","mot_de_passe":"Secret123"}'
```

### Rechercher des locations
```bash
curl "http://localhost:3000/api/locations?type=villa&prix_max=500&zone=1&tri=note"
```

### Recherche globale
```bash
curl "http://localhost:3000/api/recherche?q=plage&type=tout"
```

### Utiliser le token JWT
```bash
curl http://localhost:3000/api/auth/moi \
  -H "Authorization: Bearer VOTRE_TOKEN_ICI"
```

---

## Sécurité
- Rate limiting : 100 req/15min global, 10 req/15min sur /auth
- Mots de passe hachés avec bcrypt (coût 12)
- JWT expirant en 7 jours
- Validation de toutes les entrées (express-validator)
- Headers sécurisés (Helmet)
- CORS configuré par domaine

---

## Prochaines étapes
- [ ] Système de réservations complet
- [ ] Intégration paiement (Stripe / Konnect)
- [ ] Tableau de bord admin
- [ ] Upload d'images (Cloudinary)
- [ ] Emails automatiques (Nodemailer)
- [ ] Déploiement Railway + domaine visitdjerba.tn
