# Resource Ownership Note — Section 307, LG-8 (NGO Donation Campaigns)

Each team member owns one resource end to end (routes, request validation, controller logic, database layer, and tests):

| Team Member | Owned Resource | Route Prefix | Key Responsibilities |
| --- | --- | --- | --- |
| **Jashwanth** | `users` (Auth) | `/auth` | User registration, bcrypt password hashing, login, JWT generation/expiry, `authenticate` & `authorize` RBAC middleware |
| **Rudra Sai** | `ngos` | `/ngos` | NGO CRUD, duplicate registration checks (`409`), admin verification gate (`PATCH /ngos/:id/verify`) before NGOs can go live |
| **Tejaswani** | `campaigns` | `/campaigns` | Campaign CRUD, verified-NGO enforcement (`403`), campaign details JOIN/populate, Phase 2 search/filter/sort/pagination query API |
| **Likhith** | `donations` | `/donations` & `/campaigns/:id/donations/*` | Donation pledging/CRUD, campaign raised-amount updates, campaign donations JOIN, masked-email CSV `stream.pipeline` (`Readable` -> `Transform` -> `Writable`) with bad-row reporting |
| **Bharath** | `campaign_updates` | `/campaign-updates` | Campaign progress updates CRUD, campaign-updates JOIN/populate endpoint, coordinator ownership enforcement |
| **Dinesh** | `receipts` | `/receipts` | Receipt CRUD, async `fs/promises` `.txt` receipt generation on donation/creation, async file read/download (`GET /receipts/:id/file`), duplicate receipt conflict (`409`) |
