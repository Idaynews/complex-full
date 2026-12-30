# Lot 1 — Inventaire des tables protégées par PostgreSQL RLS et tables restantes

Ce document recense les tables nouvellement protégées par la migration `0010_multi_tenant_rls_and_fks.ts` (ainsi que `hotel_room_blocks` ajoutée par `0011_hotel_booking_reliability.ts`), les clés étrangères composites `(restaurant_id, fk_id)` ajoutées pour bloquer toute référence inter-tenant au niveau SQL, et les durcissements de politiques existantes.

## 1. Tables protégées par `0010_multi_tenant_rls_and_fks.ts` (`ENABLE` + `FORCE ROW LEVEL SECURITY`)

Toutes les tables ci-dessous disposent de la politique `tenant_isolation_policy` (`USING` et `WITH CHECK`) vérifiant :

```sql
app_bypass_rls()
OR app_is_super_admin()
OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id())
```

### Migration `0003_hotel_pms` (5 tables)
- `hotel_room_types`
- `hotel_rooms`
- `hotel_stays`
- `hotel_folio_items`
- `hotel_payments`

### Migration `0004_hotel_finance` (1 table)
- `hotel_expenses`

### Migration `0005_hotel_settings` (1 table)
- `hotel_settings`

### Migration `0006_hotel_suite` (10 tables)
- `hotel_guests`
- `hotel_companies`
- `hotel_rate_rules`
- `hotel_maintenance_tickets`
- `hotel_inventory_items`
- `hotel_inventory_movements`
- `hotel_service_requests`
- `hotel_ical_feeds`
- `hotel_night_audits`
- `hotel_messages`

### Migration `0007_hotel_restaurant_bridge` (5 tables)
- `hotel_suppliers`
- `hotel_purchase_orders`
- `hotel_cash_sessions`
- `hotel_payroll_entries`
- `hotel_b2b_invoices`

### Migration `0008_intercompany_complex` (2 tables)
- `intercompany_settlements`
- `inter_entity_requests`

### Migration `0010_hotel_staff_separation` (1 table additionnelle)
- `hotel_employees` (protégée lorsqu'elle est présente)

### Migration `0011_hotel_booking_reliability` (1 table additionnelle)
- `hotel_room_blocks` (RLS + `FORCE ROW LEVEL SECURITY` + clé étrangère composite `fk_hotel_room_blocks_rest_room`)

## 2. Contraintes d'unicité `UNIQUE(restaurant_id, id)` et clés étrangères composites

### Tables parents indexées (`uq_<table>_rest_id`)
- `orders`
- `hotel_room_types`
- `hotel_rooms`
- `hotel_stays`
- `hotel_guests`
- `hotel_companies`
- `hotel_inventory_items`
- `hotel_suppliers`
- `hotel_employees`

### Clés étrangères simples `restaurant_id → restaurants(id)` (`0007` & `0008`)
- `hotel_suppliers` (`fk_hotel_suppliers_restaurant`)
- `hotel_purchase_orders` (`fk_hotel_purchase_orders_restaurant`)
- `hotel_cash_sessions` (`fk_hotel_cash_sessions_restaurant`)
- `hotel_payroll_entries` (`fk_hotel_payroll_entries_restaurant`)
- `hotel_b2b_invoices` (`fk_hotel_b2b_invoices_restaurant`)
- `intercompany_settlements` (`fk_intercompany_settlements_restaurant`)
- `inter_entity_requests` (`fk_inter_entity_requests_restaurant`)

### Clés étrangères composites `(restaurant_id, fk_id) → parent(restaurant_id, id)`
- `orders.hotel_stay_id` → `hotel_stays` (`SET NULL`)
- `hotel_rooms.room_type_id` → `hotel_room_types` (`RESTRICT`)
- `hotel_stays.room_id` → `hotel_rooms` (`RESTRICT`)
- `hotel_stays.room_type_id` → `hotel_room_types` (`RESTRICT`)
- `hotel_stays.guest_id` → `hotel_guests` (`SET NULL`)
- `hotel_stays.company_id` → `hotel_companies` (`SET NULL`)
- `hotel_folio_items.stay_id` → `hotel_stays` (`CASCADE`)
- `hotel_folio_items.linked_order_id` → `orders` (`SET NULL`)
- `hotel_payments.stay_id` → `hotel_stays` (`CASCADE`)
- `hotel_rate_rules.room_type_id` → `hotel_room_types` (`CASCADE`)
- `hotel_maintenance_tickets.room_id` → `hotel_rooms` (`CASCADE`)
- `hotel_inventory_movements.item_id` → `hotel_inventory_items` (`CASCADE`)
- `hotel_inventory_movements.room_id` → `hotel_rooms` (`SET NULL`)
- `hotel_service_requests.room_id` → `hotel_rooms` (`CASCADE`)
- `hotel_service_requests.stay_id` → `hotel_stays` (`SET NULL`)
- `hotel_ical_feeds.room_id` → `hotel_rooms` (`CASCADE`)
- `hotel_messages.stay_id` → `hotel_stays` (`SET NULL`)
- `hotel_purchase_orders.supplier_id` → `hotel_suppliers` (`SET NULL`)
- `hotel_b2b_invoices.company_id` → `hotel_companies` (`SET NULL`)
- `hotel_b2b_invoices.stay_id` → `hotel_stays` (`SET NULL`)
- `hotel_payroll_entries.employee_id` → `hotel_employees` (`SET NULL`)
- `hotel_room_blocks.room_id` → `hotel_rooms` (`CASCADE`, migration `0011`)

## 3. Politiques durcies et vue publique

- **`menu_item_recipes`** : politique `USING` / `WITH CHECK` renforcée pour exiger simultanément l'appartenance au tenant courant sur `menu_item_recipes.restaurant_id`, `menu_items.restaurant_id` et `stocks.restaurant_id`.
- **`auth_tokens`** : accès strictement restreint à `app_bypass_rls() OR app_is_super_admin()` (aucun accès direct depuis un scope tenant ordinaire).
- **`public.public_restaurants_directory`** : vue publique en lecture exposant uniquement les métadonnées de vitrine (`id`, `name`, `slug`, `city`, `country`, `currency`, `timezone`, `opening_hours`, `reservation_enabled`, `reservation_deposit_xof`, `reservation_conditions`, `storefront_enabled`, `logo_url`, `status`, `created_at`) pour les établissements `status IN ('ACTIVE', 'TRIAL') AND deleted_at IS NULL`, sans secret, clé API, token WhatsApp ni e-mail.

## 4. Tables système / globales restantes hors scope tenant direct

Les tables historiques protégées dès `0001_initial_schema.ts` restent sous leurs politiques RLS d'origine (`tenant_isolation_policy`). Les tables purement système ou d'administration globale (par exemple `plans`, `plan_features`, `knex_migrations`, `knex_migrations_lock`) ne portent pas de `restaurant_id` et sont accessibles en lecture de référence ou réservées aux contextes `app_bypass_rls()` / `app_is_super_admin()` selon leurs politiques existantes.
