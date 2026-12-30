# Lot 1 — Architecture et mécanismes d'isolation multi-tenant

Ce document décrit les garde-fous techniques mis en place côté API, transactions SQL, WebSockets, tâches cron et journaux d'audit pour garantir une isolation stricte entre établissements en contexte SaaS.

## 1. Contexte RLS transactionnel (`src/server/auth.ts` & `src/server/db.ts`)

- **`bindTenantRlsScope`** : attache le scope tenant dérivé exclusivement de la session/JWT authentifiée via `AsyncLocalStorage`. Le middleware échoue de manière fermée (`HTTP 403`) si `restaurantId` est absent ou si l'établissement est `SUSPENDED` / `DELETED`. Les en-têtes ou paramètres clients (`X-Restaurant-Id`, `?restaurantId=...`, `body.restaurantId`) sont systématiquement ignorés.
- **`bindPublicRlsScope`** : applique un contexte public restreint pour les routes publiques sans fuite de données inter-tenant.
- **`bindSuperAdminRlsScope`** : réserve l'élévation `app_is_super_admin()` aux routes super-admin dûment authentifiées et autorisées.
- **`withTransaction` & `SET LOCAL`** : chaque requête métier hôtel/finance/direction/QR s'exécute à l'intérieur d'une transaction positionnant les variables de session PostgreSQL en mode `SET LOCAL` (`app.current_tenant_id`, `app.is_super_admin`, `app.bypass_rls`), ce qui empêche toute fuite de contexte entre requêtes sur un pool de connexions.

## 2. Élimination des accès directs hors transaction

Les appels directs `getKnex()` hors `withTransaction()` ont été éliminés dans les 7 services critiques :
1. `src/server/services/restaurant/hotelService.ts`
2. `src/server/services/restaurant/hotelFinanceService.ts`
3. `src/server/services/restaurant/hotelFinanceWorkspaceService.ts`
4. `src/server/services/restaurant/hotelSettingsService.ts`
5. `src/server/services/restaurant/hotelSuiteService.ts` (`syncIcalFeed` découpé en : transaction de lecture → `fetch()` HTTP externe hors TX → transaction d'écriture ; drapeaux `active` alignés en entiers `1`/`0`)
6. `src/server/services/restaurant/complexDirectionService.ts`
7. `src/server/services/public/hotelRoomQrService.ts`

Avant toute écriture SQL, les services vérifient l'appartenance au `restaurant_id` du tenant courant pour `guestId`, `companyId`, `roomTypeId`, `roomId`, `stayId` et `linked_order_id`, en complément des clés étrangères composites PostgreSQL.

## 3. Endpoints publics & exports sensibles

- **`getPublicHotelContext` & `listPublicHotelProperties`** : filtrent strictement sur `status IN ('ACTIVE', 'TRIAL')` et `deleted_at IS NULL` (réponse `404` si un établissement est suspendu ou supprimé).
- **Registre de police (`exportPoliceRegisterCsv`)** : chaque export est journalisé dans `audit_logs` avec l'action `HOTEL_POLICE_REGISTER_EXPORTED`.

## 4. Temps réel (WebSocket) & tâches cron

- **`src/server/ws.ts`** : chaque socket mémorise `{ room, restaurantId, sessionId, userId }`.
  - L'abonnement à `restaurant:<rid>` exige `SUPER_ADMIN` ou `auth.restaurantId === targetRid`.
  - L'abonnement à `order:<orderId>` vérifie l'appartenance de la commande via `withTenantTransaction`.
  - Exposition de `disconnectWebSocketsForRestaurant`, `disconnectWebSocketsForSession` et `disconnectWebSocketsForUser`.
- **`src/server/services/cronService.ts`** : lors de la suspension d'un établissement, la tâche n'incrémente plus le `users.token_version` global. Elle révoque uniquement les sessions rattachées à `restaurant_id = suspendedRestaurantId`, puis déconnecte ses WebSockets après commit.

## 5. Exécution des tests PostgreSQL RLS

La suite `src/tests/multi-tenant-rls-postgres.test.ts` valide l'isolation avec un rôle PostgreSQL **non-superuser et `NOBYPASSRLS`** :
- réversibilité `down` / `up` des migrations `0010_multi_tenant_rls_and_fks.ts` et `0011_hotel_booking_reliability.ts`,
- activation de `relrowsecurity` et `relforcerowsecurity` sur les tables tenant protégées,
- échec fermé sans contexte tenant,
- isolation CRUD (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) entre tenant A et tenant B,
- rejet SQL des clés étrangères composites inter-tenant,
- absence de fuite sur `auth_tokens`, `menu_item_recipes` et la vue `public.public_restaurants_directory`.

En CI, le job `postgres-rls` de `.github/workflows/quality.yml` lance automatiquement cette suite contre `postgres:16`. En local :

```bash
TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/restomax_rls_test" \
  npx tsx --test src/tests/multi-tenant-rls-postgres.test.ts
```

Si `TEST_DATABASE_URL` n'est pas défini, la suite est explicitement ignorée (`skipped`) pour ne pas bloquer l'exécution hors PostgreSQL.
