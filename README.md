# NGO Donation Campaigns API — Section 307, LG-8

A RESTful fundraising backend API where NGOs run campaigns with funding targets, donors pledge donations (with automated `.txt` receipt generation and masked-email CSV streaming), and admins verify NGOs before they go live.

- **Phase 1 (`v1-sqlite`)**: Node.js + Express + SQLite (`node:sqlite` parameterized queries, 6 related tables, JOINs, RBAC, async receipts, CSV streams)
- **Phase 2 (`v2-mongodb`)**: Node.js + Express + MongoDB / Mongoose (schemas with validation & `populate` references, JWT + RBAC, advanced `GET /campaigns` query API)
- **Roles (RBAC)**: `admin`, `ngo_coordinator`, `donor`

## Team & Resource Ownership

| Member | Resource | Responsibility |
| --- | --- | --- |
| Jashwanth | `users` / Auth | `/auth` routes, validation, bcrypt hashing, JWT auth & RBAC middleware |
| Rudra Sai | `ngos` | `/ngos` CRUD, validation, admin verification workflow |
| Tejaswani | `campaigns` | `/campaigns` CRUD, verified-NGO enforcement, details populate, Phase 2 query API |
| Likhith | `donations` | `/donations` CRUD, populate, masked-email CSV `stream.pipeline` & bad-row reporting |
| Bharath | `campaign_updates` | `/campaign-updates` CRUD, populate, coordinator ownership checks |
| Dinesh | `receipts` | `/receipts` CRUD, async `fs/promises` `.txt` receipt generation & download |

See [OWNERSHIP.md](OWNERSHIP.md) for the resource ownership note.

## Setup Steps (Phase 2: MongoDB)

1. **Prerequisites**: Node.js `>= 20.0.0` and a local MongoDB instance or MongoDB Atlas cluster.
   *(To run Phase 1 SQLite instead, checkout tag `v1-sqlite` with Node.js `>= 22.5.0`.)*
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Configure environment variables**:
   Copy `.env.example` to `.env` and set `JWT_SECRET` and `MONGODB_URI`:
   ```bash
   cp .env.example .env
   ```
   - **Local MongoDB**:
     ```env
     MONGODB_URI=mongodb://127.0.0.1:27017/ngo_donation_campaigns
     ```
   - **MongoDB Atlas**:
     ```env
     MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/ngo_donation_campaigns?retryWrites=true&w=majority
     ```
4. **Seed sample data** (optional, populates MongoDB collections and generates sample receipt `.txt` files):
   ```bash
   npm run seed
   ```
5. **Start the server**:
   ```bash
   npm start
   ```
6. **Run the automated test suite**:
   ```bash
   npm test
   ```

## Environment Variables (`.env.example`)

| Variable | Description | Example / Default |
| --- | --- | --- |
| `PORT` | HTTP server port | `5000` |
| `NODE_ENV` | Runtime environment | `development` |
| `JWT_SECRET` | Secret key used to sign/verify JWTs (required, min 8 chars) | `replace_with_a_strong_secret_key` |
| `JWT_EXPIRES_IN` | JWT expiration duration | `1d` |
| `MONGODB_URI` | MongoDB connection URI (local or Atlas) | `mongodb://127.0.0.1:27017/ngo_donation_campaigns` |
| `LOG_DIR` | Directory where `error.log` is written | `./logs` |
| `RECEIPTS_DIR` | Directory where donation receipt `.txt` files are saved | `./storage/receipts` |
| `EXPORTS_DIR` | Directory where masked CSV exports and bad-row reports are saved | `./storage/exports` |

## Query API (`GET /campaigns`)

Protected by JWT + RBAC (`admin`, `ngo_coordinator`, `donor`). Supports combining all query parameters:
- `search` or `title`: case-insensitive title search
- `cause`: case-insensitive cause filter
- `city`: case-insensitive city filter
- `minPercentFunded` / `maxPercentFunded`: percent-funded range filter (`(raisedAmount / targetAmount) * 100`)
- `sortBy`: `target` (or `targetAmount`), `raisedAmount`, `endDate`, `createdAt`
- `order`: `asc` or `desc` (default `desc`)
- `page` & `limit`: pagination (default `page=1`, `limit=10`, max `100`)

## Sample Input & Seed Files

- `data/sample_donations.csv`: Sample donation CSV containing valid rows and intentionally invalid rows (bad email, zero/negative amount, missing columns) for the `stream.pipeline` Transform task.
- `data/sample_receipt_input.json`: Seed dataset for users, NGOs, campaigns, donations, and sample receipt file generation.

## Endpoint Table

| Method | Endpoint | Access (RBAC) | Purpose | Owner |
| --- | --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | Register user (`admin`, `ngo_coordinator`, `donor`) | Jashwanth |
| `POST` | `/auth/login` | Public | Login and issue JWT | Jashwanth |
| `GET` | `/auth/me` | `admin`, `ngo_coordinator`, `donor` | Get authenticated user profile | Jashwanth |
| `POST` | `/ngos` | `ngo_coordinator`, `admin` | Create NGO (`pending` verification) | Rudra Sai |
| `GET` | `/ngos` | `admin`, `ngo_coordinator`, `donor` | List all NGOs (populated coordinator) | Rudra Sai |
| `GET` | `/ngos/:id` | `admin`, `ngo_coordinator`, `donor` | Get NGO by ID | Rudra Sai |
| `PUT` | `/ngos/:id` | `ngo_coordinator` (owner), `admin` | Update NGO details | Rudra Sai |
| `PATCH` | `/ngos/:id/verify` | `admin` | Verify or reject NGO before campaigns go live | Rudra Sai |
| `DELETE` | `/ngos/:id` | `ngo_coordinator` (owner), `admin` | Delete NGO | Rudra Sai |
| `POST` | `/campaigns` | `ngo_coordinator` (owner), `admin` | Create campaign (requires verified NGO) | Tejaswani |
| `GET` | `/campaigns` | `admin`, `ngo_coordinator`, `donor` | Search, filter, sort, and paginate campaigns | Tejaswani |
| `GET` | `/campaigns/:id` | `admin`, `ngo_coordinator`, `donor` | Get campaign by ID (populated NGO) | Tejaswani |
| `GET` | `/campaigns/:id/details` | `admin`, `ngo_coordinator`, `donor` | Get campaign full details with NGO, donation count & updates | Tejaswani |
| `PUT` | `/campaigns/:id` | `ngo_coordinator` (owner), `admin` | Update campaign | Tejaswani |
| `PATCH` | `/campaigns/:id/status` | `ngo_coordinator` (owner), `admin` | Update campaign status | Tejaswani |
| `DELETE` | `/campaigns/:id` | `ngo_coordinator` (owner), `admin` | Delete campaign | Tejaswani |
| `GET` | `/health` | Public | Health check | Likhith |
| `GET` | `/campaigns/:id/donations/export` | `ngo_coordinator` (owner), `admin` | Stream campaign donations to CSV with masked emails (`stream.pipeline`) | Likhith |
| `POST` | `/campaigns/:id/donations/mask-csv` | `ngo_coordinator` (owner), `admin` | Stream CSV file via `fs.createReadStream` -> `Transform` (mask + bad rows) -> `fs.createWriteStream` | Likhith |
| `POST` | `/donations` | `donor` | Pledge donation, increment raised amount, generate receipt `.txt` | Likhith |
| `GET` | `/donations` | `admin`, `ngo_coordinator`, `donor` | List donations scoped by role | Likhith |
| `GET` | `/donations/campaign/:campaignId` | `ngo_coordinator` (owner), `admin` | List donations for a campaign (populated donor & campaign) | Likhith |
| `GET` | `/donations/:id` | `admin`, `ngo_coordinator`, `donor` | Get donation by ID (ownership checked) | Likhith |
| `PUT` | `/donations/:id` | `donor` (owner), `admin` | Update donation message or status | Likhith |
| `DELETE` | `/donations/:id` | `admin` | Delete donation and adjust raised amount | Likhith |
| `POST` | `/campaign-updates` | `ngo_coordinator` (owner), `admin` | Post progress update for a campaign | Bharath |
| `GET` | `/campaign-updates` | `admin`, `ngo_coordinator`, `donor` | List all campaign updates | Bharath |
| `GET` | `/campaign-updates/campaign/:campaignId` | `admin`, `ngo_coordinator`, `donor` | List updates for a campaign (populated campaign & author) | Bharath |
| `GET` | `/campaign-updates/:id` | `admin`, `ngo_coordinator`, `donor` | Get campaign update by ID | Bharath |
| `PUT` | `/campaign-updates/:id` | `ngo_coordinator` (owner), `admin` | Update campaign update | Bharath |
| `DELETE` | `/campaign-updates/:id` | `ngo_coordinator` (owner), `admin` | Delete campaign update | Bharath |
| `POST` | `/receipts` | `admin`, `ngo_coordinator`, `donor` | Generate receipt & `.txt` file (`409` if already exists) | Dinesh |
| `GET` | `/receipts` | `admin`, `ngo_coordinator`, `donor` | List receipts scoped by role | Dinesh |
| `GET` | `/receipts/:id` | `admin`, `ngo_coordinator`, `donor` | Get receipt metadata by ID (populated) | Dinesh |
| `GET` | `/receipts/:id/file` | `admin`, `ngo_coordinator`, `donor` | Read/download receipt `.txt` file via `fs/promises` | Dinesh |
| `PUT` | `/receipts/:id` | `ngo_coordinator` (owner), `admin` | Update receipt notes & regenerate `.txt` file | Dinesh |
| `DELETE` | `/receipts/:id` | `admin` | Delete receipt record and `.txt` file | Dinesh |

NGOs module owner: Rudra Sai
