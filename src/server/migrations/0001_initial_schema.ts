import type { Knex } from 'knex';
import { getDbClientType } from '../knex.ts';

/**
 * Schéma initial unifié et vierge de Resto’MAX (SQLite en dev/test, PostgreSQL en production).
 * Aucune dépendance externe, aucun rôle DBA préalable requis : l’isolation multi-tenant
 * PostgreSQL RLS s’appuie directement sur les GUC locaux à la transaction.
 */
const ORDERED_TABLES = ["restaurants","accounting_accounts","tenants","users","accounting_archives","accounting_entries","accounting_entry_lines","audit_chain_heads","audit_logs","auth_tokens","b2b_invoices","cash_register_sessions","contact_leads","cron_job_runs","customers","customer_credit_transactions","orders","customer_reviews","restaurant_spaces","dining_tables","notifications","email_retry_queue","purchase_orders","expenses","fne_invoices","inventory_counts","stocks","inventory_count_lines","loyalty_transactions","menu_categories","menu_combos","menu_item_recipes","menu_items","menu_item_stock_adjustments","menu_item_stock_movements","order_items","payments","payment_refunds","payment_webhook_events","payroll_entries","plans","platform_invoices","platform_settings","pos_offline_vault_backups","pos_offline_vault_backup_chunks","promotions","purchase_order_items","qr_codes","qr_table_sessions","qr_order_additions","rate_limit_buckets","reservations","restaurant_counters","restaurant_members","sessions","staff_shifts","staff_time_clocks","stock_alert_settings","stock_control_sessions","stock_control_session_lines","stock_movements","stock_raw_categories","subscriptions","supplier_payments","suppliers","support_tickets","table_calls","ticket_messages","treasury_accounts","treasury_movements","whatsapp_logs"] as const;

const DIRECT_TENANT_TABLES = [
  "accounting_accounts",
  "accounting_archives",
  "accounting_entries",
  "audit_chain_heads",
  "audit_logs",
  "b2b_invoices",
  "cash_register_sessions",
  "customer_credit_transactions",
  "customer_reviews",
  "customers",
  "dining_tables",
  "email_retry_queue",
  "expenses",
  "fne_invoices",
  "inventory_counts",
  "loyalty_transactions",
  "menu_categories",
  "menu_combos",
  "menu_item_stock_adjustments",
  "menu_item_stock_movements",
  "menu_items",
  "notifications",
  "orders",
  "payment_refunds",
  "payment_webhook_events",
  "payments",
  "payroll_entries",
  "platform_invoices",
  "pos_offline_vault_backup_chunks",
  "pos_offline_vault_backups",
  "promotions",
  "purchase_orders",
  "qr_codes",
  "qr_order_additions",
  "qr_table_sessions",
  "reservations",
  "restaurant_counters",
  "restaurant_members",
  "restaurant_spaces",
  "staff_shifts",
  "staff_time_clocks",
  "stock_alert_settings",
  "stock_control_session_lines",
  "stock_control_sessions",
  "stock_movements",
  "stock_raw_categories",
  "stocks",
  "subscriptions",
  "supplier_payments",
  "suppliers",
  "support_tickets",
  "table_calls",
  "treasury_accounts",
  "treasury_movements",
  "whatsapp_logs"
] as const;

const CHILD_TENANT_POLICIES: ReadonlyArray<readonly [string, string]> = [
  ["order_items", "EXISTS (SELECT 1 FROM orders o WHERE o.id = order_items.order_id AND o.restaurant_id = app_current_tenant_id())"],
  ["purchase_order_items", "EXISTS (SELECT 1 FROM purchase_orders po WHERE po.id = purchase_order_items.purchase_order_id AND po.restaurant_id = app_current_tenant_id())"],
  ["ticket_messages", "EXISTS (SELECT 1 FROM support_tickets st WHERE st.id = ticket_messages.ticket_id AND st.restaurant_id = app_current_tenant_id())"],
  ["inventory_count_lines", "EXISTS (SELECT 1 FROM inventory_counts ic WHERE ic.id = inventory_count_lines.inventory_count_id AND ic.restaurant_id = app_current_tenant_id())"],
  ["menu_item_recipes", "EXISTS (SELECT 1 FROM menu_items mi WHERE mi.id = menu_item_recipes.menu_item_id AND mi.restaurant_id = app_current_tenant_id())"],
  ["accounting_entry_lines", "EXISTS (SELECT 1 FROM accounting_entries ae WHERE ae.id = accounting_entry_lines.entry_id AND ae.restaurant_id = app_current_tenant_id())"],
];

export async function up(knex: Knex): Promise<void> {
  // 1. Création des tables (ordre topologique des clés étrangères)
  await knex.schema.createTable("restaurants", (table) => {
    table.string("id").primary();
    table.string("name").notNullable();
    table.string("slug").notNullable();
    table.string("email").notNullable();
    table.string("phone").notNullable().defaultTo("");
    table.string("address").notNullable().defaultTo("");
    table.string("city").notNullable().defaultTo("Abidjan");
    table.string("country").notNullable().defaultTo("Côte d'Ivoire");
    table.string("currency").notNullable().defaultTo("XOF");
    table.string("timezone").notNullable().defaultTo("Africa/Abidjan");
    table.double("tax_rate_percent").notNullable().defaultTo(18);
    table.double("service_fee_percent").notNullable().defaultTo(0);
    table.string("opening_hours").notNullable().defaultTo("08:00 - 23:30");
    table.string("payment_mode").notNullable().defaultTo("TEST");
    table.string("payment_provider").notNullable().defaultTo("UNIVERSAL_API");
    table.string("payment_gateway_url").notNullable().defaultTo("");
    table.string("payment_public_key").notNullable().defaultTo("");
    table.string("payment_secret_key").notNullable().defaultTo("");
    table.string("payment_webhook_secret").notNullable().defaultTo("");
    table.text("printer_settings_json").notNullable().defaultTo("{\"paperWidth\":\"80mm\",\"connectionType\":\"BROWSER\",\"printerHost\":\"\",\"printerPort\":9100,\"autoPrintReceipt\":false,\"autoPrintKitchenTicket\":false}");
    table.integer("reservation_enabled").notNullable().defaultTo(1);
    table.integer("reservation_deposit_xof").notNullable().defaultTo(5000);
    table.text("reservation_conditions").notNullable().defaultTo("Acompte déduit de votre addition finale. Annulation ou modification gratuite jusqu'à 2h avant l'heure prévue. Retard toléré : 20 min.");
    table.string("status").notNullable().defaultTo("TRIAL");
    table.string("deleted_at").nullable();
    table.string("created_at").notNullable();
    table.integer("whatsapp_enabled").notNullable().defaultTo(0);
    table.string("whatsapp_phone_number_id").notNullable().defaultTo("");
    table.string("whatsapp_access_token").notNullable().defaultTo("");
    table.integer("storefront_enabled").notNullable().defaultTo(1);
    table.integer("delivery_enabled").notNullable().defaultTo(1);
    table.text("delivery_zones_json").notNullable().defaultTo("[{\"id\":\"zone_cocody\",\"name\":\"Cocody / Plateau\",\"feeXof\":1500,\"minOrderXof\":5000},{\"id\":\"zone_marcory\",\"name\":\"Marcory / Zone 4\",\"feeXof\":2000,\"minOrderXof\":5000},{\"id\":\"zone_yop\",\"name\":\"Yopougon / Abobo\",\"feeXof\":2500,\"minOrderXof\":8000}]");
    table.text("pickup_slots_json").notNullable().defaultTo("[\"Dès que possible (20 min)\",\"12:30 - 13:00\",\"13:00 - 13:30\",\"19:30 - 20:00\",\"20:00 - 20:30\"]");
    table.integer("loyalty_enabled").notNullable().defaultTo(1);
    table.integer("loyalty_points_per_1000_xof").notNullable().defaultTo(10);
    table.integer("loyalty_xof_per_point").notNullable().defaultTo(25);
    table.string("stock_out_policy").notNullable().defaultTo("ALLOW_NEGATIVE");
    table.double("latitude").nullable();
    table.double("longitude").nullable();
    table.integer("delivery_base_fee_xof").notNullable().defaultTo(1000);
    table.integer("delivery_per_km_xof").notNullable().defaultTo(300);
    table.double("delivery_max_km").notNullable().defaultTo(25);
    table.integer("fne_enabled").notNullable().defaultTo(0);
    table.string("fne_mode").notNullable().defaultTo("SANDBOX");
    table.string("fne_ncc").notNullable().defaultTo("");
    table.string("fne_tax_regime").notNullable().defaultTo("RNI");
    table.string("fne_establishment").notNullable().defaultTo("");
    table.string("fne_point_of_sale").notNullable().defaultTo("POS-01");
    table.string("fne_api_url").notNullable().defaultTo("");
    table.text("fne_api_key").notNullable().defaultTo("");
    table.integer("auto_accounting_sync").notNullable().defaultTo(1);
    table.integer("cash_variance_tolerance_xof").notNullable().defaultTo(1000);
    table.integer("default_customer_credit_limit_xof").notNullable().defaultTo(50000);
    table.integer("default_supplier_terms_days").notNullable().defaultTo(15);
    table.double("payroll_overtime_multiplier").notNullable().defaultTo(1.25);
    table.integer("fiscal_year_start_month").notNullable().defaultTo(1);
    table.text("logo_url").nullable();
  });
  await knex.schema.createTable("accounting_accounts", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("code").notNullable();
    table.string("label").notNullable();
    table.integer("account_class").notNullable();
    table.string("category").notNullable();
    table.string("normal_side").notNullable();
    table.integer("is_system").notNullable().defaultTo(0);
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("tenants", (table) => {
    table.string("id").primary();
    table.string("name").notNullable();
    table.string("slug").notNullable();
    table.string("email").notNullable();
    table.string("phone").notNullable().defaultTo("");
    table.string("address").notNullable().defaultTo("");
    table.string("city").notNullable().defaultTo("Abidjan");
    table.string("country").notNullable().defaultTo("Côte d'Ivoire");
    table.string("currency").notNullable().defaultTo("XOF");
    table.string("timezone").notNullable().defaultTo("Africa/Abidjan");
    table.double("tax_rate_percent").notNullable().defaultTo(18);
    table.double("service_fee_percent").notNullable().defaultTo(0);
    table.string("opening_hours").notNullable().defaultTo("08:00 - 23:30");
    table.string("payment_mode").notNullable().defaultTo("TEST");
    table.string("payment_provider").notNullable().defaultTo("UNIVERSAL_API");
    table.string("payment_gateway_url").notNullable().defaultTo("");
    table.string("payment_public_key").notNullable().defaultTo("");
    table.string("payment_secret_key").notNullable().defaultTo("");
    table.string("payment_webhook_secret").notNullable().defaultTo("");
    table.string("status").notNullable().defaultTo("TRIAL");
    table.string("deleted_at").nullable();
    table.string("created_at").notNullable();
    table.text("printer_settings_json").notNullable().defaultTo("{\"paperWidth\":\"80mm\",\"connectionType\":\"BROWSER\",\"printerHost\":\"\",\"printerPort\":9100,\"autoPrintReceipt\":false,\"autoPrintKitchenTicket\":false}");
    table.check("status IN ('TRIAL', 'ACTIVE', 'SUSPENDED', 'DELETED')", [], "chk_tenants_status");
  });
  await knex.schema.createTable("users", (table) => {
    table.string("id").primary();
    table.string("tenant_id").nullable().references("id").inTable("tenants").onDelete("CASCADE");
    table.string("email").nullable();
    table.string("password_hash").notNullable();
    table.string("full_name").notNullable();
    table.string("phone").nullable();
    table.string("status").notNullable().defaultTo("ACTIVE");
    table.integer("token_version").notNullable().defaultTo(1);
    table.string("last_login_at").nullable();
    table.string("role").notNullable().defaultTo("OWNER");
    table.string("global_role").notNullable().defaultTo("USER");
    table.text("permissions_json").notNullable().defaultTo("[]");
    table.string("created_at").notNullable();
    table.string("updated_at").nullable();
    table.integer("email_verified").notNullable().defaultTo(0);
    table.string("email_verified_at").nullable();
    table.string("pin_hash").nullable();
    table.integer("activation_pending").notNullable().defaultTo(0);
    table.string("invited_at").nullable();
    table.string("activated_at").nullable();
    table.text("username").nullable();
    table.check("global_role = 'SUPER_ADMIN' OR tenant_id IS NOT NULL", [], "chk_users_tenant_required");
    table.check("role IN ('SUPER_ADMIN', 'OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN_BAR')", [], "chk_users_role");
    table.check("status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')", [], "chk_users_status");
  });
  await knex.schema.createTable("accounting_archives", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("period_month").notNullable();
    table.string("period_start").notNullable();
    table.string("period_end").notNullable();
    table.integer("entry_count").notNullable().defaultTo(0);
    table.integer("fne_count").notNullable().defaultTo(0);
    table.integer("total_debit_xof").notNullable().defaultTo(0);
    table.integer("total_credit_xof").notNullable().defaultTo(0);
    table.integer("total_fne_ttc_xof").notNullable().defaultTo(0);
    table.string("prev_archive_hash").notNullable().defaultTo("GENESIS");
    table.string("payload_hash").notNullable();
    table.string("archive_hash").notNullable();
    table.string("signature_hmac").notNullable();
    table.text("snapshot_json").notNullable();
    table.string("created_by_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    table.string("trigger_mode").notNullable().defaultTo("MANUAL");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("accounting_entries", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("entry_number").notNullable();
    table.string("entry_date").notNullable();
    table.string("journal_code").notNullable().defaultTo("OD");
    table.string("reference").notNullable().defaultTo("");
    table.string("description").notNullable();
    table.string("source_type").notNullable().defaultTo("MANUAL");
    table.string("source_id").nullable();
    table.string("status").notNullable().defaultTo("POSTED");
    table.string("reversed_entry_id").nullable();
    table.integer("total_debit_xof").notNullable().defaultTo(0);
    table.integer("total_credit_xof").notNullable().defaultTo(0);
    table.string("created_by_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("accounting_entry_lines", (table) => {
    table.string("id").primary();
    table.string("entry_id").notNullable().references("id").inTable("accounting_entries").onDelete("CASCADE");
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("account_id").notNullable().references("id").inTable("accounting_accounts").onDelete("RESTRICT");
    table.string("account_code").notNullable();
    table.string("account_label").notNullable();
    table.string("label").notNullable().defaultTo("");
    table.integer("debit_xof").notNullable().defaultTo(0);
    table.integer("credit_xof").notNullable().defaultTo(0);
    table.integer("line_order").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("audit_chain_heads", (table) => {
    table.string("chain_scope").primary();
    table.string("restaurant_id").nullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.integer("last_seq").notNullable().defaultTo(0);
    table.string("last_hash").notNullable().defaultTo("GENESIS");
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("audit_logs", (table) => {
    table.string("id").primary();
    table.string("actor_user_id").nullable();
    table.string("actor_email").notNullable();
    table.string("actor_role").notNullable();
    table.string("restaurant_id").nullable();
    table.string("action").notNullable();
    table.string("target_type").notNullable();
    table.string("target_id").notNullable();
    table.text("details").notNullable().defaultTo("");
    table.string("created_at").notNullable();
    table.string("chain_scope").nullable();
    table.integer("chain_seq").nullable();
    table.string("prev_hash").nullable();
    table.string("entry_hash").nullable();
    table.string("signature_hmac").nullable();
  });
  await knex.schema.createTable("auth_tokens", (table) => {
    table.string("id").primary();
    table.string("user_id").notNullable();
    table.string("email").notNullable();
    table.string("token_hash").notNullable();
    table.string("token_type").notNullable();
    table.string("expires_at").notNullable();
    table.string("used_at").nullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("b2b_invoices", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("invoice_number").notNullable();
    table.string("doc_type").notNullable().defaultTo("PROFORMA");
    table.string("client_name").notNullable();
    table.string("client_company").notNullable().defaultTo("");
    table.string("client_tax_id").notNullable().defaultTo("");
    table.string("client_email").notNullable().defaultTo("");
    table.string("client_phone").notNullable().defaultTo("");
    table.text("client_address").notNullable().defaultTo("");
    table.text("items_json").notNullable().defaultTo("[]");
    table.integer("subtotal_ht_xof").notNullable().defaultTo(0);
    table.double("tax_rate_percent").notNullable().defaultTo(18);
    table.integer("tax_xof").notNullable().defaultTo(0);
    table.integer("total_ttc_xof").notNullable().defaultTo(0);
    table.string("status").notNullable().defaultTo("DRAFT");
    table.string("due_date").nullable();
    table.text("notes").notNullable().defaultTo("");
    table.string("created_at").notNullable();
    table.string("converted_invoice_id").nullable();
    table.string("source_proforma_id").nullable();
  });
  await knex.schema.createTable("cash_register_sessions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("z_number").notNullable().defaultTo("");
    table.string("opened_by_user_id").nullable();
    table.string("opened_by_name").notNullable();
    table.integer("opening_float_xof").notNullable().defaultTo(0);
    table.string("opened_at").notNullable();
    table.string("closed_by_user_id").nullable();
    table.string("closed_by_name").nullable();
    table.string("closed_at").nullable();
    table.string("status").notNullable().defaultTo("OPEN");
    table.integer("expected_cash_xof").notNullable().defaultTo(0);
    table.integer("expected_mobile_xof").notNullable().defaultTo(0);
    table.integer("expected_card_xof").notNullable().defaultTo(0);
    table.integer("counted_cash_xof").notNullable().defaultTo(0);
    table.integer("counted_mobile_xof").notNullable().defaultTo(0);
    table.integer("counted_card_xof").notNullable().defaultTo(0);
    table.integer("variance_xof").notNullable().defaultTo(0);
    table.integer("total_sales_xof").notNullable().defaultTo(0);
    table.integer("refunds_xof").notNullable().defaultTo(0);
    table.integer("orders_count").notNullable().defaultTo(0);
    table.text("notes").notNullable().defaultTo("");
  });
  await knex.schema.createTable("contact_leads", (table) => {
    table.string("id").primary();
    table.string("lead_type").notNullable();
    table.string("full_name").notNullable();
    table.string("email").notNullable();
    table.string("phone").notNullable().defaultTo("");
    table.string("restaurant_name").notNullable().defaultTo("");
    table.string("city").notNullable().defaultTo("");
    table.text("message").notNullable().defaultTo("");
    table.string("created_at").notNullable();
    table.string("status").notNullable().defaultTo("NEW");
    table.text("admin_notes").notNullable().defaultTo("");
    table.string("converted_restaurant_id").nullable();
  });
  await knex.schema.createTable("cron_job_runs", (table) => {
    table.string("id").primary();
    table.string("trigger_source").notNullable();
    table.string("status").notNullable();
    table.integer("duration_ms").notNullable().defaultTo(0);
    table.text("summary_json").notNullable().defaultTo("{}");
    table.text("error_message").notNullable().defaultTo("");
    table.string("started_at").notNullable();
    table.string("finished_at").notNullable();
  });
  await knex.schema.createTable("customers", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("full_name").notNullable();
    table.string("phone").notNullable();
    table.string("email").notNullable().defaultTo("");
    table.integer("loyalty_points").notNullable().defaultTo(0);
    table.integer("total_spent_xof").notNullable().defaultTo(0);
    table.integer("visits_count").notNullable().defaultTo(0);
    table.text("preferences").notNullable().defaultTo("");
    table.string("created_at").notNullable();
    table.integer("credit_limit_xof").notNullable().defaultTo(50000);
    table.integer("credit_balance_xof").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("customer_credit_transactions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("customer_id").notNullable().references("id").inTable("customers").onDelete("CASCADE");
    table.string("order_id").nullable();
    table.string("tx_type").notNullable();
    table.integer("amount_xof").notNullable();
    table.integer("balance_after_xof").notNullable().defaultTo(0);
    table.string("treasury_account_id").nullable();
    table.string("payment_method").notNullable().defaultTo("CASH");
    table.string("reference").notNullable().defaultTo("");
    table.text("notes").notNullable().defaultTo("");
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("orders", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("order_number").notNullable();
    table.string("order_type").notNullable();
    table.string("table_id").nullable();
    table.string("customer_name").notNullable().defaultTo("Client comptoir");
    table.string("status").notNullable().defaultTo("PENDING");
    table.integer("subtotal_xof").notNullable();
    table.integer("discount_xof").notNullable().defaultTo(0);
    table.integer("tax_xof").notNullable().defaultTo(0);
    table.integer("total_xof").notNullable();
    table.integer("paid_xof").notNullable().defaultTo(0);
    table.text("notes").notNullable().defaultTo("");
    table.string("idempotency_key").nullable();
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
    table.string("customer_phone").notNullable().defaultTo("");
    table.text("delivery_address").notNullable().defaultTo("");
    table.string("delivery_zone").notNullable().defaultTo("");
    table.integer("delivery_fee_xof").notNullable().defaultTo(0);
    table.string("scheduled_slot").notNullable().defaultTo("");
    table.string("promo_code").notNullable().defaultTo("");
    table.integer("loyalty_points_used").notNullable().defaultTo(0);
    table.integer("loyalty_points_earned").notNullable().defaultTo(0);
    table.text("customer_email").nullable();
    table.double("delivery_lat").nullable();
    table.double("delivery_lng").nullable();
    table.text("delivery_place_id").nullable();
    table.double("delivery_distance_km").nullable();
    table.integer("delivery_duration_min").nullable();
    table.string("service_status").notNullable().defaultTo("OPEN");
    table.string("idempotency_fingerprint", 64).nullable();
  });
  await knex.schema.createTable("customer_reviews", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("order_id").nullable().references("id").inTable("orders").onDelete("CASCADE");
    table.string("order_number").notNullable().defaultTo("");
    table.string("table_label").notNullable().defaultTo("");
    table.string("customer_name").notNullable().defaultTo("Client");
    table.integer("rating").notNullable();
    table.integer("service_rating").notNullable().defaultTo(5);
    table.integer("food_rating").notNullable().defaultTo(5);
    table.integer("speed_rating").notNullable().defaultTo(5);
    table.string("waiter_name").notNullable().defaultTo("");
    table.string("channel").notNullable().defaultTo("QR_ORDER");
    table.text("comment").notNullable().defaultTo("");
    table.text("reply").notNullable().defaultTo("");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("restaurant_spaces", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("name").notNullable();
    table.text("description").notNullable().defaultTo("");
    table.integer("sort_order").notNullable().defaultTo(0);
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("dining_tables", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("zone").notNullable().defaultTo("Salle principale");
    table.string("label").notNullable();
    table.integer("capacity").notNullable().defaultTo(4);
    table.string("status").notNullable().defaultTo("AVAILABLE");
    table.integer("pos_x").notNullable().defaultTo(40);
    table.integer("pos_y").notNullable().defaultTo(40);
    table.string("shape").notNullable().defaultTo("ROUND");
    table.string("assigned_waiter_user_id").nullable();
    table.string("assigned_waiter_name").notNullable().defaultTo("");
    table.string("space_id").nullable().references("id").inTable("restaurant_spaces").onDelete("SET NULL");
  });
  await knex.schema.createTable("notifications", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("type").notNullable();
    table.string("title").notNullable();
    table.text("message").notNullable();
    table.string("stock_id").nullable();
    table.integer("email_dispatched").notNullable().defaultTo(0);
    table.text("email_recipients").notNullable().defaultTo("");
    table.string("email_status").notNullable().defaultTo("SKIPPED");
    table.integer("is_read").notNullable().defaultTo(0);
    table.string("created_at").notNullable();
    table.string("target_user_id").nullable();
    table.string("order_id").nullable();
    table.string("table_id").nullable();
  });
  await knex.schema.createTable("email_retry_queue", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").nullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("notification_id").nullable().references("id").inTable("notifications").onDelete("SET NULL");
    table.string("job_type").notNullable();
    table.string("recipient_email").notNullable();
    table.string("subject").notNullable();
    table.text("payload_encrypted").notNullable();
    table.string("status").notNullable().defaultTo("PENDING");
    table.integer("retry_count").notNullable().defaultTo(0);
    table.integer("max_retries").notNullable().defaultTo(5);
    table.string("next_retry_at").nullable();
    table.string("last_retry_at").nullable();
    table.text("last_error").notNullable().defaultTo("");
    table.string("sent_at").nullable();
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("purchase_orders", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("po_number").notNullable();
    table.string("supplier_name").notNullable();
    table.string("status").notNullable().defaultTo("DRAFT");
    table.integer("total_cost_xof").notNullable().defaultTo(0);
    table.text("notes").notNullable().defaultTo("");
    table.string("expected_date").nullable();
    table.string("received_at").nullable();
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
    table.string("supplier_id").nullable();
    table.integer("paid_amount_xof").notNullable().defaultTo(0);
    table.string("payment_status").notNullable().defaultTo("UNPAID");
    table.string("due_date").nullable();
  });
  await knex.schema.createTable("expenses", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("category").notNullable();
    table.text("description").notNullable();
    table.integer("amount_xof").notNullable();
    table.string("expense_date").notNullable();
    table.string("created_at").notNullable();
    table.string("purchase_order_id").nullable().references("id").inTable("purchase_orders").onDelete("SET NULL");
    table.string("treasury_account_id").nullable();
    table.string("payment_method").notNullable().defaultTo("CASH");
    table.string("supplier_id").nullable();
    table.string("charge_type").notNullable().defaultTo("VARIABLE");
    table.string("status").notNullable().defaultTo("PAID");
    table.string("reference").notNullable().defaultTo("");
    table.text("notes").notNullable().defaultTo("");
  });
  await knex.schema.createTable("fne_invoices", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("fne_reference").notNullable();
    table.string("fne_token").notNullable();
    table.text("verification_url").notNullable();
    table.text("qr_payload").notNullable();
    table.string("invoice_type").notNullable().defaultTo("SALE");
    table.string("source_type").notNullable().defaultTo("MANUAL");
    table.string("source_id").nullable();
    table.string("parent_fne_id").nullable().references("id").inTable("fne_invoices").onDelete("SET NULL");
    table.string("client_type").notNullable().defaultTo("B2C");
    table.string("client_name").notNullable();
    table.string("client_company").notNullable().defaultTo("");
    table.string("client_ncc").notNullable().defaultTo("");
    table.string("client_phone").notNullable().defaultTo("");
    table.string("client_email").notNullable().defaultTo("");
    table.string("payment_method").notNullable().defaultTo("CASH");
    table.string("currency").notNullable().defaultTo("XOF");
    table.text("items_json").notNullable();
    table.integer("subtotal_ht_xof").notNullable().defaultTo(0);
    table.double("tax_rate_percent").notNullable().defaultTo(18);
    table.integer("tax_xof").notNullable().defaultTo(0);
    table.integer("other_taxes_xof").notNullable().defaultTo(0);
    table.integer("total_ttc_xof").notNullable().defaultTo(0);
    table.string("mode").notNullable().defaultTo("SANDBOX");
    table.string("status").notNullable().defaultTo("CERTIFIED");
    table.string("certified_at").notNullable();
    table.string("created_by_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    table.text("raw_response_json").notNullable().defaultTo("{}");
    table.string("created_at").notNullable();
    table.integer("retry_count").notNullable().defaultTo(0);
    table.integer("max_retries").notNullable().defaultTo(5);
    table.string("next_retry_at").nullable();
    table.string("last_retry_at").nullable();
    table.text("last_error").notNullable().defaultTo("");
  });
  await knex.schema.createTable("inventory_counts", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("title").notNullable();
    table.string("stock_section").notNullable().defaultTo("ALL");
    table.string("status").notNullable().defaultTo("VALIDATED");
    table.text("notes").notNullable().defaultTo("");
    table.integer("total_variance_xof").notNullable().defaultTo(0);
    table.string("created_by_name").notNullable().defaultTo("");
    table.string("validated_at").nullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("stocks", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("name").notNullable();
    table.string("unit").notNullable().defaultTo("kg");
    table.double("quantity").notNullable().defaultTo(0);
    table.double("min_threshold").notNullable().defaultTo(5);
    table.integer("unit_cost_xof").notNullable().defaultTo(0);
    table.string("supplier_name").notNullable().defaultTo("");
    table.string("updated_at").notNullable();
    table.string("stock_section").notNullable().defaultTo("KITCHEN");
    table.integer("manual_tracking").notNullable().defaultTo(0);
    table.string("stock_kind").notNullable().defaultTo("COMPONENT");
    table.string("deleted_at").nullable();
    table.string("kitchen_stock_type").nullable();
    table.string("source_stock_id").nullable();
    table.string("raw_category").notNullable().defaultTo("");
  });
  await knex.schema.createTable("inventory_count_lines", (table) => {
    table.string("id").primary();
    table.string("inventory_count_id").notNullable().references("id").inTable("inventory_counts").onDelete("CASCADE");
    table.string("stock_id").notNullable().references("id").inTable("stocks").onDelete("CASCADE");
    table.string("stock_name").notNullable();
    table.string("unit").notNullable().defaultTo("kg");
    table.double("expected_qty").notNullable();
    table.double("counted_qty").notNullable();
    table.double("variance_qty").notNullable();
    table.integer("unit_cost_xof").notNullable().defaultTo(0);
    table.integer("variance_xof").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("loyalty_transactions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("customer_id").notNullable().references("id").inTable("customers").onDelete("CASCADE");
    table.string("order_id").nullable().references("id").inTable("orders").onDelete("SET NULL");
    table.integer("points_delta").notNullable();
    table.text("reason").notNullable().defaultTo("");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("menu_categories", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("name").notNullable();
    table.string("station").notNullable().defaultTo("KITCHEN");
    table.integer("sort_order").notNullable().defaultTo(0);
    table.integer("active").notNullable().defaultTo(1);
  });
  await knex.schema.createTable("menu_combos", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("name").notNullable();
    table.text("description").notNullable().defaultTo("");
    table.integer("price_xof").notNullable();
    table.string("image_url").nullable();
    table.integer("is_daily_special").notNullable().defaultTo(0);
    table.text("items_json").notNullable().defaultTo("[]");
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
    table.integer("base_price_xof").notNullable().defaultTo(0);
    table.double("discount_percent").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("menu_item_recipes", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("menu_item_id").notNullable();
    table.string("stock_id").notNullable();
    table.double("quantity_per_unit").notNullable();
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
    table.string("recipe_unit").nullable();
    table.integer("is_optional").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("menu_items", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("category_id").notNullable();
    table.string("name").notNullable();
    table.text("description").notNullable().defaultTo("");
    table.integer("price_xof").notNullable();
    table.integer("cost_price_xof").notNullable().defaultTo(0);
    table.text("image_url").nullable();
    table.integer("available").notNullable().defaultTo(1);
    table.integer("sort_order").notNullable().defaultTo(0);
    table.text("options_json").notNullable().defaultTo("[]");
    table.string("created_at").notNullable();
    table.text("option_groups_json").notNullable().defaultTo("[]");
    table.integer("stock_tracking_enabled").notNullable().defaultTo(0);
    table.double("stock_quantity").nullable();
    table.double("stock_min_quantity").notNullable().defaultTo(0);
    table.string("stock_id").nullable().references("id").inTable("stocks").onDelete("SET NULL");
    table.text("portions_json").notNullable().defaultTo("[]");
    table.string("deleted_at").nullable();
  });
  await knex.schema.createTable("menu_item_stock_adjustments", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("menu_item_id").notNullable().references("id").inTable("menu_items").onDelete("CASCADE");
    table.double("quantity_delta").notNullable();
    table.string("reason").notNullable();
    table.string("created_by_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("menu_item_stock_movements", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("order_id").notNullable().references("id").inTable("orders").onDelete("CASCADE");
    table.string("menu_item_id").notNullable().references("id").inTable("menu_items").onDelete("RESTRICT");
    table.double("quantity_delta").notNullable();
    table.string("movement_type").notNullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("order_items", (table) => {
    table.string("id").primary();
    table.string("order_id").notNullable();
    table.string("menu_item_id").notNullable();
    table.string("name").notNullable();
    table.string("station").notNullable();
    table.integer("unit_price_xof").notNullable();
    table.string("options_summary").notNullable().defaultTo("");
    table.integer("options_delta_xof").notNullable().defaultTo(0);
    table.integer("quantity").notNullable();
    table.integer("line_total_xof").notNullable();
    table.text("notes").notNullable().defaultTo("");
    table.string("prep_status").notNullable().defaultTo("PENDING");
    table.integer("cost_price_xof").nullable();
    table.string("portion_id", 80).nullable();
    table.string("portion_label", 80).nullable();
  });
  await knex.schema.createTable("payments", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("order_id").notNullable();
    table.integer("amount_xof").notNullable();
    table.string("method").notNullable();
    table.string("status").notNullable().defaultTo("PAID");
    table.string("mode").notNullable().defaultTo("TEST");
    table.string("reference").notNullable();
    table.string("idempotency_key").nullable();
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
    table.string("currency").notNullable().defaultTo("XOF");
    table.string("provider").notNullable().defaultTo("INTERNAL");
    table.string("provider_token").nullable();
    table.string("checkout_url").nullable();
    table.integer("refunded_amount_xof").notNullable().defaultTo(0);
    table.text("refund_reason").notNullable().defaultTo("");
    table.string("confirmed_at").nullable();
    table.string("updated_at").nullable();
  });
  await knex.schema.createTable("payment_refunds", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("payment_id").notNullable().references("id").inTable("payments").onDelete("CASCADE");
    table.string("order_id").notNullable().references("id").inTable("orders").onDelete("CASCADE");
    table.string("idempotency_key").notNullable();
    table.string("request_fingerprint").notNullable();
    table.integer("amount_xof").notNullable();
    table.integer("refunded_amount_xof").notNullable();
    table.integer("remaining_refundable_xof").notNullable();
    table.string("payment_status").notNullable();
    table.string("order_status").notNullable();
    table.string("reason").notNullable().defaultTo("");
    table.string("created_by_user_id").nullable().references("id").inTable("users").onDelete("SET NULL");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("payment_webhook_events", (table) => {
    table.string("id").primary();
    table.string("provider").notNullable().defaultTo("UNIVERSAL_API");
    table.string("event_key").notNullable();
    table.string("provider_token").nullable();
    table.string("target_type").notNullable();
    table.string("target_id").nullable();
    table.string("restaurant_id").nullable();
    table.string("status").notNullable().defaultTo("RECEIVED");
    table.integer("amount_xof").nullable();
    table.string("currency").nullable();
    table.string("payload_hash").notNullable();
    table.text("error_message").notNullable().defaultTo("");
    table.string("received_at").notNullable();
    table.string("processed_at").nullable();
  });
  await knex.schema.createTable("payroll_entries", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("member_id").nullable();
    table.string("user_id").notNullable();
    table.string("staff_name").notNullable();
    table.string("role").notNullable().defaultTo("WAITER");
    table.string("period_month").notNullable();
    table.double("worked_hours").notNullable().defaultTo(0);
    table.integer("base_amount_xof").notNullable().defaultTo(0);
    table.integer("hours_amount_xof").notNullable().defaultTo(0);
    table.integer("bonus_xof").notNullable().defaultTo(0);
    table.integer("advance_deduction_xof").notNullable().defaultTo(0);
    table.integer("other_deduction_xof").notNullable().defaultTo(0);
    table.integer("net_amount_xof").notNullable().defaultTo(0);
    table.string("status").notNullable().defaultTo("DRAFT");
    table.string("treasury_account_id").nullable();
    table.string("payment_method").notNullable().defaultTo("CASH");
    table.string("paid_at").nullable();
    table.text("notes").notNullable().defaultTo("");
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("plans", (table) => {
    table.string("id").primary();
    table.string("code").notNullable();
    table.string("name").notNullable();
    table.text("tagline").notNullable();
    table.integer("price_monthly_xof").notNullable();
    table.integer("price_yearly_xof").notNullable();
    table.integer("trial_days").notNullable().defaultTo(14);
    table.integer("max_tables").notNullable();
    table.integer("max_staff").notNullable();
    table.integer("max_menu_items").notNullable();
    table.integer("is_demo_pricing").notNullable().defaultTo(1);
    table.integer("is_featured").notNullable().defaultTo(0);
    table.text("features_json").notNullable().defaultTo("[]");
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("platform_invoices", (table) => {
    table.string("id").primary();
    table.string("invoice_number").notNullable();
    table.string("restaurant_id").notNullable();
    table.string("subscription_id").nullable();
    table.integer("amount_xof").notNullable();
    table.string("status").notNullable().defaultTo("PAID");
    table.string("payment_method").notNullable();
    table.string("mode").notNullable().defaultTo("TEST");
    table.string("paid_at").nullable();
    table.string("created_at").notNullable();
    table.string("payment_token").notNullable().defaultTo("");
    table.text("checkout_url").notNullable().defaultTo("");
    table.string("plan_id").nullable();
    table.string("billing_cycle").notNullable().defaultTo("MONTHLY");
    table.integer("is_renewal").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("platform_settings", (table) => {
    table.string("key").primary();
    table.text("value").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("pos_offline_vault_backups", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("user_id").notNullable().references("id").inTable("users").onDelete("CASCADE");
    table.integer("chunk_count").notNullable();
    table.integer("total_bytes").notNullable();
    table.string("sha256", 64).notNullable();
    table.string("status", 16).notNullable().defaultTo("UPLOADING");
    table.string("created_at").notNullable();
    table.string("completed_at").nullable();
  });
  await knex.schema.createTable("pos_offline_vault_backup_chunks", (table) => {
    table.string("id").primary();
    table.string("backup_id").notNullable().references("id").inTable("pos_offline_vault_backups").onDelete("CASCADE");
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("user_id").notNullable().references("id").inTable("users").onDelete("CASCADE");
    table.integer("chunk_index").notNullable();
    table.text("payload").notNullable();
    table.integer("byte_length").notNullable();
  });
  await knex.schema.createTable("promotions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("name").notNullable();
    table.string("code").nullable();
    table.string("promo_type").notNullable().defaultTo("PROMO_CODE");
    table.string("discount_type").notNullable().defaultTo("PERCENT");
    table.integer("discount_value").notNullable().defaultTo(10);
    table.integer("min_order_xof").notNullable().defaultTo(0);
    table.text("days_json").notNullable().defaultTo("[0,1,2,3,4,5,6]");
    table.string("start_time").notNullable().defaultTo("17:00");
    table.string("end_time").notNullable().defaultTo("20:00");
    table.string("category_id").nullable();
    table.integer("max_uses").nullable();
    table.integer("uses_count").notNullable().defaultTo(0);
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("purchase_order_items", (table) => {
    table.string("id").primary();
    table.string("purchase_order_id").notNullable();
    table.string("stock_id").notNullable();
    table.string("stock_name").notNullable();
    table.string("unit").notNullable();
    table.double("quantity").notNullable();
    table.integer("unit_cost_xof").notNullable().defaultTo(0);
    table.integer("line_total_xof").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("qr_codes", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("table_id").nullable();
    table.string("token").notNullable();
    table.integer("version").notNullable().defaultTo(1);
    table.string("status").notNullable().defaultTo("ACTIVE");
    table.string("created_at").notNullable();
    table.string("revoked_at").nullable();
  });
  await knex.schema.createTable("qr_table_sessions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("table_id").nullable();
    table.string("qr_token").notNullable();
    table.string("expires_at").notNullable();
    table.string("created_at").notNullable();
    table.string("order_id").nullable();
  });
  await knex.schema.createTable("qr_order_additions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("session_id").notNullable().references("id").inTable("qr_table_sessions").onDelete("CASCADE");
    table.string("order_id").notNullable().references("id").inTable("orders").onDelete("CASCADE");
    table.string("idempotency_key").notNullable();
    table.integer("total_xof").notNullable();
    table.string("created_at").notNullable();
    table.string("idempotency_fingerprint", 64).nullable();
  });
  await knex.schema.createTable("rate_limit_buckets", (table) => {
    table.string("bucket_key").primary();
    table.integer("hits").notNullable().defaultTo(0);
    table.bigInteger("reset_at_ms").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("reservations", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("customer_name").notNullable();
    table.string("customer_phone").notNullable();
    table.string("customer_email").notNullable().defaultTo("");
    table.integer("party_size").notNullable().defaultTo(2);
    table.string("reserved_at").notNullable();
    table.string("table_id").nullable();
    table.string("status").notNullable().defaultTo("CONFIRMED");
    table.text("notes").notNullable().defaultTo("");
    table.integer("deposit_required_xof").notNullable().defaultTo(0);
    table.integer("deposit_paid_xof").notNullable().defaultTo(0);
    table.string("deposit_payment_method").notNullable().defaultTo("");
    table.string("deposit_payment_ref").notNullable().defaultTo("");
    table.integer("accepted_conditions").notNullable().defaultTo(0);
    table.string("source").notNullable().defaultTo("INTERNAL");
    table.string("idempotency_key").nullable();
    table.string("created_at").notNullable();
    table.integer("duration_minutes").notNullable().defaultTo(120);
    table.string("idempotency_fingerprint", 64).nullable();
    table.string("whatsapp_last_status").notNullable().defaultTo("");
    table.string("whatsapp_confirmed_at").nullable();
    table.string("whatsapp_last_message_id").nullable();
    table.string("deposit_payment_token").nullable();
    table.text("deposit_checkout_url").notNullable().defaultTo("");
    table.string("deposit_status").notNullable().defaultTo("NONE");
    table.string("deposit_paid_at").nullable();
  });
  await knex.schema.createTable("restaurant_counters", (table) => {
    table.string("restaurant_id").primary().references("id").inTable("restaurants").onDelete("CASCADE");
    table.integer("order_seq").notNullable().defaultTo(1000);
    table.integer("b2b_seq").notNullable().defaultTo(0);
    table.integer("z_seq").notNullable().defaultTo(0);
    table.string("updated_at").notNullable();
    table.integer("po_seq").notNullable().defaultTo(1000);
    table.integer("fne_seq").notNullable().defaultTo(0);
    table.integer("acc_seq").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("restaurant_members", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("user_id").notNullable();
    table.string("role").notNullable();
    table.text("custom_permissions_json").notNullable().defaultTo("[]");
    table.string("status").notNullable().defaultTo("ACTIVE");
    table.string("created_at").notNullable();
    table.string("employment_type").notNullable().defaultTo("SALARIED");
    table.integer("base_salary_xof").notNullable().defaultTo(0);
    table.integer("hourly_rate_xof").notNullable().defaultTo(0);
    table.integer("default_bonus_xof").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("sessions", (table) => {
    table.string("id").primary();
    table.string("user_id").notNullable();
    table.string("restaurant_id").nullable();
    table.string("expires_at").notNullable();
    table.string("revoked_at").nullable();
    table.string("user_agent").nullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("staff_shifts", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("user_id").notNullable().references("id").inTable("users").onDelete("CASCADE");
    table.string("staff_name").notNullable();
    table.string("role").notNullable();
    table.string("shift_date").notNullable();
    table.string("start_time").notNullable();
    table.string("end_time").notNullable();
    table.text("notes").notNullable().defaultTo("");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("staff_time_clocks", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("user_id").notNullable().references("id").inTable("users").onDelete("CASCADE");
    table.string("staff_name").notNullable();
    table.string("role").notNullable();
    table.string("clock_in_at").notNullable();
    table.string("clock_out_at").nullable();
    table.integer("duration_minutes").notNullable().defaultTo(0);
    table.text("notes").notNullable().defaultTo("");
  });
  await knex.schema.createTable("stock_alert_settings", (table) => {
    table.string("restaurant_id").primary();
    table.integer("in_app_enabled").notNullable().defaultTo(1);
    table.integer("email_enabled").notNullable().defaultTo(1);
    table.text("recipient_emails").notNullable().defaultTo("");
    table.string("smtp_host").notNullable().defaultTo("");
    table.integer("smtp_port").notNullable().defaultTo(587);
    table.integer("smtp_secure").notNullable().defaultTo(0);
    table.string("smtp_user").notNullable().defaultTo("");
    table.string("smtp_pass").notNullable().defaultTo("");
    table.string("smtp_from").notNullable().defaultTo("");
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("stock_control_sessions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("session_number").notNullable();
    table.string("status").notNullable().defaultTo("OPEN");
    table.string("opened_by_user_id").nullable();
    table.string("opened_by_name").notNullable().defaultTo("");
    table.string("opened_at").notNullable();
    table.string("closed_by_user_id").nullable();
    table.string("closed_by_name").notNullable().defaultTo("");
    table.string("closed_at").nullable();
    table.text("notes").notNullable().defaultTo("");
    table.integer("prep_estimate_xof").notNullable().defaultTo(0);
  });
  await knex.schema.createTable("stock_control_session_lines", (table) => {
    table.string("id").primary();
    table.string("session_id").notNullable().references("id").inTable("stock_control_sessions").onDelete("CASCADE");
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("raw_stock_id").notNullable();
    table.string("raw_stock_name").notNullable();
    table.string("raw_stock_unit").notNullable().defaultTo("");
    table.string("controlled_stock_id").notNullable();
    table.string("controlled_stock_name").notNullable();
    table.string("controlled_stock_unit").notNullable().defaultTo("");
    table.integer("unit_cost_xof").notNullable().defaultTo(0);
    table.double("opening_controlled_qty").notNullable().defaultTo(0);
    table.double("imported_qty").notNullable().defaultTo(0);
    table.double("returned_qty").notNullable().defaultTo(0);
    table.double("consumed_qty").notNullable().defaultTo(0);
    table.double("remaining_at_close_qty").nullable();
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("stock_movements", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("stock_id").notNullable();
    table.string("movement_type").notNullable();
    table.double("quantity_delta").notNullable();
    table.text("reason").notNullable().defaultTo("");
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
    table.string("waste_category").notNullable().defaultTo("");
    table.string("order_id").nullable();
    table.string("control_session_id").nullable();
  });
  await knex.schema.createTable("stock_raw_categories", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("name").notNullable();
    table.integer("sort_order").notNullable().defaultTo(0);
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("subscriptions", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("plan_id").notNullable();
    table.string("billing_cycle").notNullable().defaultTo("MONTHLY");
    table.string("status").notNullable().defaultTo("TRIAL");
    table.string("trial_ends_at").nullable();
    table.string("current_period_start").notNullable();
    table.string("current_period_end").notNullable();
    table.string("created_at").notNullable();
    table.integer("auto_renew").notNullable().defaultTo(1);
    table.string("preferred_payment_method").notNullable().defaultTo("WAVE");
    table.string("last_payment_token").notNullable().defaultTo("");
    table.string("past_due_since").nullable();
    table.string("expired_at").nullable();
  });
  await knex.schema.createTable("supplier_payments", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("supplier_id").nullable();
    table.string("purchase_order_id").nullable();
    table.string("supplier_name").notNullable();
    table.string("treasury_account_id").nullable();
    table.string("payment_method").notNullable().defaultTo("CASH");
    table.integer("amount_xof").notNullable();
    table.string("reference").notNullable().defaultTo("");
    table.text("notes").notNullable().defaultTo("");
    table.string("paid_at").notNullable();
    table.string("created_by_user_id").nullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("suppliers", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("name").notNullable();
    table.string("contact_name").notNullable().defaultTo("");
    table.string("phone").notNullable().defaultTo("");
    table.string("email").notNullable().defaultTo("");
    table.string("address").notNullable().defaultTo("");
    table.string("tax_id").notNullable().defaultTo("");
    table.string("category").notNullable().defaultTo("ALIMENTAIRE");
    table.integer("payment_terms_days").notNullable().defaultTo(15);
    table.text("notes").notNullable().defaultTo("");
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("support_tickets", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").nullable();
    table.string("created_by_email").notNullable();
    table.string("subject").notNullable();
    table.string("category").notNullable();
    table.string("priority").notNullable().defaultTo("MEDIUM");
    table.string("status").notNullable().defaultTo("OPEN");
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("table_calls", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("table_id").notNullable().references("id").inTable("dining_tables").onDelete("CASCADE");
    table.string("table_label").notNullable();
    table.string("call_type").notNullable().defaultTo("WAITER");
    table.text("note").notNullable().defaultTo("");
    table.string("status").notNullable().defaultTo("PENDING");
    table.string("acknowledged_by_name").nullable();
    table.string("acknowledged_at").nullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("ticket_messages", (table) => {
    table.string("id").primary();
    table.string("ticket_id").notNullable();
    table.string("author").notNullable();
    table.string("role").notNullable();
    table.text("body").notNullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("treasury_accounts", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("code").notNullable();
    table.string("label").notNullable();
    table.string("account_type").notNullable().defaultTo("CASH");
    table.string("syscohada_code").notNullable().defaultTo("571");
    table.integer("balance_xof").notNullable().defaultTo(0);
    table.integer("is_default").notNullable().defaultTo(0);
    table.integer("active").notNullable().defaultTo(1);
    table.string("created_at").notNullable();
    table.string("updated_at").notNullable();
  });
  await knex.schema.createTable("treasury_movements", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable().references("id").inTable("restaurants").onDelete("CASCADE");
    table.string("treasury_account_id").notNullable().references("id").inTable("treasury_accounts").onDelete("CASCADE");
    table.string("direction").notNullable();
    table.integer("amount_xof").notNullable();
    table.string("category").notNullable().defaultTo("MANUAL");
    table.string("label").notNullable();
    table.string("reference").notNullable().defaultTo("");
    table.string("source_type").notNullable().defaultTo("MANUAL");
    table.string("source_id").nullable();
    table.string("transfer_pair_id").nullable();
    table.string("created_by_user_id").nullable();
    table.string("movement_date").notNullable();
    table.string("created_at").notNullable();
  });
  await knex.schema.createTable("whatsapp_logs", (table) => {
    table.string("id").primary();
    table.string("restaurant_id").notNullable();
    table.string("recipient_phone").notNullable();
    table.string("message_type").notNullable();
    table.text("body").notNullable();
    table.string("status").notNullable();
    table.string("external_message_id").nullable();
    table.text("error_message").nullable();
    table.string("created_at").notNullable();
    table.string("reservation_id").nullable();
    table.integer("retry_count").notNullable().defaultTo(0);
    table.integer("max_retries").notNullable().defaultTo(5);
    table.string("next_retry_at").nullable();
    table.string("last_retry_at").nullable();
  });


  // 3. Index de performance et contraintes d’unicité partielles / insensibles à la casse
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_accounting_accounts_class\" on \"accounting_accounts\" (\"restaurant_id\", \"account_class\", \"code\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_accounting_accounts_restaurant_code\" on \"accounting_accounts\" (\"restaurant_id\", \"code\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_accounting_archives_created\" on \"accounting_archives\" (\"restaurant_id\", \"created_at\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_accounting_archives_period\" on \"accounting_archives\" (\"restaurant_id\", \"period_month\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_accounting_entries_date\" on \"accounting_entries\" (\"restaurant_id\", \"entry_date\", \"journal_code\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_accounting_entries_source\" on \"accounting_entries\" (\"restaurant_id\", \"source_type\", \"source_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_accounting_entries_number\" on \"accounting_entries\" (\"restaurant_id\", \"entry_number\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_accounting_lines_account\" on \"accounting_entry_lines\" (\"restaurant_id\", \"account_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_accounting_lines_entry\" on \"accounting_entry_lines\" (\"entry_id\", \"line_order\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_audit_chain_heads_restaurant\" on \"audit_chain_heads\" (\"restaurant_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_audit_logs_chain ON audit_logs (chain_scope, chain_seq)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_audit_logs_restaurant_created ON audit_logs(restaurant_id, created_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_auth_tokens_hash ON auth_tokens(token_hash, token_type)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"b2b_invoices_invoice_number_unique\" on \"b2b_invoices\" (\"invoice_number\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_b2b_invoices_restaurant_created\" on \"b2b_invoices\" (\"restaurant_id\", \"created_at\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS idx_b2b_invoices_restaurant_number ON b2b_invoices(restaurant_id, invoice_number)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_b2b_invoices_source_proforma ON b2b_invoices (restaurant_id, source_proforma_id) WHERE source_proforma_id IS NOT NULL");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_register_one_open_per_tenant ON cash_register_sessions(restaurant_id) WHERE status = 'OPEN'");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_cash_register_restaurant_status\" on \"cash_register_sessions\" (\"restaurant_id\", \"status\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_cron_job_runs_started\" on \"cron_job_runs\" (\"started_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_customer_credit_tx\" on \"customer_credit_transactions\" (\"restaurant_id\", \"customer_id\", \"created_at\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"customer_reviews_order_id_unique\" on \"customer_reviews\" (\"order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_reviews_restaurant_created\" on \"customer_reviews\" (\"restaurant_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_dining_tables_space_id_fk\" ON \"dining_tables\" (\"space_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_email_retry_queue_due\" on \"email_retry_queue\" (\"status\", \"next_retry_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_email_retry_queue_restaurant\" on \"email_retry_queue\" (\"restaurant_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_expenses_purchase_order_id_fk\" ON \"expenses\" (\"purchase_order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_expenses_restaurant_date ON expenses (restaurant_id, expense_date)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_expenses_purchase_order ON expenses (restaurant_id, purchase_order_id) WHERE purchase_order_id IS NOT NULL");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_fne_invoices_restaurant_created\" on \"fne_invoices\" (\"restaurant_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_fne_invoices_retry ON fne_invoices (status, next_retry_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_fne_invoices_source\" on \"fne_invoices\" (\"restaurant_id\", \"source_type\", \"source_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_fne_invoices_restaurant_ref\" on \"fne_invoices\" (\"restaurant_id\", \"fne_reference\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_fne_invoices_unique_source_sale ON fne_invoices (restaurant_id, source_type, source_id) WHERE source_type <> 'MANUAL' AND source_id IS NOT NULL AND invoice_type = 'SALE'");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_inv_count_lines_parent\" on \"inventory_count_lines\" (\"inventory_count_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_inventory_count_lines_stock_id_fk\" ON \"inventory_count_lines\" (\"stock_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_inv_counts_restaurant_created\" on \"inventory_counts\" (\"restaurant_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_loyalty_transactions_customer_id_fk\" ON \"loyalty_transactions\" (\"customer_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_loyalty_transactions_order_id_fk\" ON \"loyalty_transactions\" (\"order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_loyalty_tx_restaurant_cust\" on \"loyalty_transactions\" (\"restaurant_id\", \"customer_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_combos_restaurant\" on \"menu_combos\" (\"restaurant_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_recipes_restaurant\" on \"menu_item_recipes\" (\"restaurant_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_recipe_item_stock\" on \"menu_item_recipes\" (\"menu_item_id\", \"stock_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_adjustments_created_by_fk\" ON \"menu_item_stock_adjustments\" (\"created_by_user_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_adjustments_item\" on \"menu_item_stock_adjustments\" (\"restaurant_id\", \"menu_item_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_adjustments_menu_item_id_fk\" ON \"menu_item_stock_adjustments\" (\"menu_item_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_movement_item\" on \"menu_item_stock_movements\" (\"restaurant_id\", \"order_id\", \"menu_item_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_movements_menu_item_id_fk\" ON \"menu_item_stock_movements\" (\"menu_item_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_movements_order\" on \"menu_item_stock_movements\" (\"restaurant_id\", \"order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_menu_item_stock_movements_order_id_fk\" ON \"menu_item_stock_movements\" (\"order_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_item_stock_cancel_restore ON menu_item_stock_movements (restaurant_id, order_id, menu_item_id) WHERE movement_type = 'CANCEL_RESTORE'");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_menu_items_rid_deleted ON menu_items (restaurant_id, deleted_at)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_items_restaurant_stock ON menu_items (restaurant_id, stock_id) WHERE stock_id IS NOT NULL AND deleted_at IS NULL");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_notifications_restaurant_created ON notifications(restaurant_id, created_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_orders_restaurant_created ON orders(restaurant_id, created_at)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_restaurant_order_number ON orders(restaurant_id, order_number)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_orders_restaurant_status ON orders(restaurant_id, status)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_orders_restaurant_table_status ON orders(restaurant_id, table_id, status)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"orders_restaurant_id_idempotency_key_unique\" on \"orders\" (\"restaurant_id\", \"idempotency_key\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_payment_refunds_created_by_fk\" ON \"payment_refunds\" (\"created_by_user_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_payment_refunds_order_id_fk\" ON \"payment_refunds\" (\"order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_payment_refunds_payment\" on \"payment_refunds\" (\"restaurant_id\", \"payment_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_payment_refunds_payment_id_fk\" ON \"payment_refunds\" (\"payment_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_payment_refunds_restaurant_created ON payment_refunds (restaurant_id, created_at)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_payment_refunds_idempotency\" on \"payment_refunds\" (\"restaurant_id\", \"payment_id\", \"idempotency_key\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_webhook_events_restaurant\" on \"payment_webhook_events\" (\"restaurant_id\", \"received_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_webhook_events_token\" on \"payment_webhook_events\" (\"provider_token\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"payment_webhook_events_event_key_unique\" on \"payment_webhook_events\" (\"event_key\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_payments_provider_token ON payments(provider_token)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_payments_restaurant_created ON payments(restaurant_id, created_at)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"payments_restaurant_id_idempotency_key_unique\" on \"payments\" (\"restaurant_id\", \"idempotency_key\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_payroll_period\" on \"payroll_entries\" (\"restaurant_id\", \"period_month\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_payroll_rest_user_month\" on \"payroll_entries\" (\"restaurant_id\", \"user_id\", \"period_month\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"plans_code_unique\" on \"plans\" (\"code\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_platform_invoices_payment_token ON platform_invoices(payment_token)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"platform_invoices_invoice_number_unique\" on \"platform_invoices\" (\"invoice_number\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_pos_vault_chunk_scope\" on \"pos_offline_vault_backup_chunks\" (\"restaurant_id\", \"user_id\", \"backup_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_pos_vault_backup_chunk\" on \"pos_offline_vault_backup_chunks\" (\"backup_id\", \"chunk_index\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_pos_vault_backup_scope\" on \"pos_offline_vault_backups\" (\"restaurant_id\", \"user_id\", \"status\", \"completed_at\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_pos_vault_one_ready_backup ON pos_offline_vault_backups (restaurant_id, user_id) WHERE status = 'READY'");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_promotions_restaurant_code\" on \"promotions\" (\"restaurant_id\", \"code\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_orders_restaurant_number ON purchase_orders(restaurant_id, po_number)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"qr_codes_token_unique\" on \"qr_codes\" (\"token\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_qr_order_additions_order\" on \"qr_order_additions\" (\"restaurant_id\", \"order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_qr_order_additions_order_id_fk\" ON \"qr_order_additions\" (\"order_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_qr_order_additions_session_id_fk\" ON \"qr_order_additions\" (\"session_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_qr_order_additions_idempotency\" on \"qr_order_additions\" (\"restaurant_id\", \"idempotency_key\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_qr_table_sessions_expires_at ON qr_table_sessions (expires_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_qr_table_sessions_order ON qr_table_sessions (restaurant_id, table_id, order_id)");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_rate_limit_reset_at\" on \"rate_limit_buckets\" (\"reset_at_ms\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_reservations_deposit_payment_token ON reservations (deposit_payment_token)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS idx_reservations_idem ON reservations(restaurant_id, idempotency_key) WHERE idempotency_key IS NOT NULL");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_reservations_table_slot ON reservations (restaurant_id, table_id, status, reserved_at)");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"restaurant_members_restaurant_id_user_id_unique\" on \"restaurant_members\" (\"restaurant_id\", \"user_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_restaurant_spaces_order\" on \"restaurant_spaces\" (\"restaurant_id\", \"active\", \"sort_order\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_restaurant_spaces_name_ci ON restaurant_spaces (restaurant_id, lower(name))");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"restaurants_slug_unique\" on \"restaurants\" (\"slug\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_staff_shifts_restaurant_date\" on \"staff_shifts\" (\"restaurant_id\", \"shift_date\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_staff_shifts_user_id_fk\" ON \"staff_shifts\" (\"user_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_staff_clocks_restaurant_in\" on \"staff_time_clocks\" (\"restaurant_id\", \"clock_in_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_staff_time_clocks_user_id_fk\" ON \"staff_time_clocks\" (\"user_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_scs_lines_rid_session\" on \"stock_control_session_lines\" (\"restaurant_id\", \"session_id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_scs_line_session_controlled\" on \"stock_control_session_lines\" (\"session_id\", \"controlled_stock_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_stock_control_sessions_rid_opened\" on \"stock_control_sessions\" (\"restaurant_id\", \"opened_at\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_control_sessions_open ON stock_control_sessions (restaurant_id) WHERE status = 'OPEN'");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stock_movements_control_session ON stock_movements (restaurant_id, control_session_id)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stock_movements_restaurant_created ON stock_movements(restaurant_id, created_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stock_movements_restaurant_order ON stock_movements(restaurant_id, order_id)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stock_movements_restaurant_stock ON stock_movements(restaurant_id, stock_id, created_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_stock_raw_categories_rid_sort\" on \"stock_raw_categories\" (\"restaurant_id\", \"sort_order\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_stock_raw_categories_rid_name\" on \"stock_raw_categories\" (\"restaurant_id\", \"name\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stocks_raw_category ON stocks (restaurant_id, stock_section, kitchen_stock_type, raw_category)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stocks_restaurant_kind_section ON stocks (restaurant_id, stock_kind, stock_section)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stocks_restaurant_section ON stocks(restaurant_id, stock_section)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stocks_rid_deleted ON stocks (restaurant_id, deleted_at)");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_stocks_source_stock ON stocks (restaurant_id, source_stock_id)");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_supplier_payments_date\" on \"supplier_payments\" (\"restaurant_id\", \"paid_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_suppliers_restaurant_name\" on \"suppliers\" (\"restaurant_id\", \"name\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_table_calls_restaurant_status\" on \"table_calls\" (\"restaurant_id\", \"status\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_table_calls_table_id_fk\" ON \"table_calls\" (\"table_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_tenants_status\" on \"tenants\" (\"status\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"tenants_slug_unique\" on \"tenants\" (\"slug\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_treasury_accounts_type\" on \"treasury_accounts\" (\"restaurant_id\", \"account_type\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_treasury_accounts_rest_code\" on \"treasury_accounts\" (\"restaurant_id\", \"code\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_treasury_movements_account\" on \"treasury_movements\" (\"treasury_account_id\", \"created_at\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_treasury_movements_date\" on \"treasury_movements\" (\"restaurant_id\", \"movement_date\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_treasury_movements_source ON treasury_movements (restaurant_id, source_type, source_id, direction) WHERE source_id IS NOT NULL AND source_type <> 'MANUAL'");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_users_tenant_id\" on \"users\" (\"tenant_id\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_users_tenant_role\" on \"users\" (\"tenant_id\", \"role\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS \"idx_users_tenant_status\" on \"users\" (\"tenant_id\", \"status\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_ci ON users (lower(email)) WHERE email IS NOT NULL");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_users_tenant_email\" on \"users\" (\"tenant_id\", \"email\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"uq_users_tenant_user\" on \"users\" (\"tenant_id\", \"id\")");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_ci ON users (lower(username)) WHERE username IS NOT NULL");
  await knex.raw("CREATE UNIQUE INDEX IF NOT EXISTS \"users_email_unique\" on \"users\" (\"email\")");
  await knex.raw("CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_retry ON whatsapp_logs (status, next_retry_at)");

  // 4. Isolation multi-tenant PostgreSQL (RLS standard sans rôle DBA préalable)
  if (getDbClientType(knex) !== 'pg') return;

  await knex.raw(`
    CREATE OR REPLACE FUNCTION public.app_current_tenant_id() RETURNS text
    LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
      SELECT NULLIF(pg_catalog.current_setting('app.current_tenant_id', true), '')
    $$;
  `);
  await knex.raw(`
    CREATE OR REPLACE FUNCTION public.app_bypass_rls() RETURNS boolean
    LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
      SELECT COALESCE(pg_catalog.current_setting('app.bypass_rls', true), 'false') = 'true'
    $$;
  `);
  await knex.raw(`
    CREATE OR REPLACE FUNCTION public.app_is_super_admin() RETURNS boolean
    LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
      SELECT COALESCE(pg_catalog.current_setting('app.current_global_role', true), '') = 'SUPER_ADMIN'
    $$;
  `);

  for (const tbl of ['restaurants', 'tenants']) {
    await knex.raw(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE "${tbl}" FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation_policy ON "${tbl}"`);
    await knex.raw(`
      CREATE POLICY tenant_isolation_policy ON "${tbl}"
      USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND id = app_current_tenant_id()))
      WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND id = app_current_tenant_id()))
    `);
  }

  await knex.raw('ALTER TABLE "users" ENABLE ROW LEVEL SECURITY');
  await knex.raw('ALTER TABLE "users" FORCE ROW LEVEL SECURITY');
  await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "users"');
  await knex.raw(`
    CREATE POLICY tenant_isolation_policy ON "users"
    USING (
      app_bypass_rls() OR app_is_super_admin()
      OR (app_current_tenant_id() IS NOT NULL AND (
        tenant_id = app_current_tenant_id()
        OR EXISTS (SELECT 1 FROM restaurant_members rm WHERE rm.user_id = users.id AND rm.restaurant_id = app_current_tenant_id())
      ))
    )
    WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND tenant_id = app_current_tenant_id()))
  `);

  await knex.raw('ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY');
  await knex.raw('ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY');
  await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "sessions"');
  await knex.raw(`
    CREATE POLICY tenant_isolation_policy ON "sessions"
    USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id()))
    WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id()))
  `);

  await knex.raw('ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY');
  await knex.raw('ALTER TABLE "auth_tokens" FORCE ROW LEVEL SECURITY');
  await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "auth_tokens"');
  await knex.raw(`
    CREATE POLICY tenant_isolation_policy ON "auth_tokens"
    USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND EXISTS (SELECT 1 FROM restaurant_members rm WHERE rm.user_id = auth_tokens.user_id AND rm.restaurant_id = app_current_tenant_id())))
    WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND EXISTS (SELECT 1 FROM restaurant_members rm WHERE rm.user_id = auth_tokens.user_id AND rm.restaurant_id = app_current_tenant_id())))
  `);

  for (const tbl of DIRECT_TENANT_TABLES) {
    await knex.raw(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE "${tbl}" FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation_policy ON "${tbl}"`);
    await knex.raw(`
      CREATE POLICY tenant_isolation_policy ON "${tbl}"
      USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id()))
      WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id()))
    `);
  }

  for (const [tbl, cond] of CHILD_TENANT_POLICIES) {
    await knex.raw(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE "${tbl}" FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation_policy ON "${tbl}"`);
    await knex.raw(`
      CREATE POLICY tenant_isolation_policy ON "${tbl}"
      USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND ${cond}))
      WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND ${cond}))
    `);
  }

  // Tables plateforme & télémétrie interne
  for (const tbl of ['plans', 'platform_settings', 'contact_leads']) {
    await knex.raw(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE "${tbl}" FORCE ROW LEVEL SECURITY`);
  }
  await knex.raw('DROP POLICY IF EXISTS platform_select_policy ON plans');
  await knex.raw('CREATE POLICY platform_select_policy ON plans FOR SELECT USING (active = 1 OR app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_insert_policy ON plans');
  await knex.raw('CREATE POLICY platform_insert_policy ON plans FOR INSERT WITH CHECK (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_update_policy ON plans');
  await knex.raw('CREATE POLICY platform_update_policy ON plans FOR UPDATE USING (app_is_super_admin() OR app_bypass_rls()) WITH CHECK (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_delete_policy ON plans');
  await knex.raw('CREATE POLICY platform_delete_policy ON plans FOR DELETE USING (app_is_super_admin() OR app_bypass_rls())');

  await knex.raw('DROP POLICY IF EXISTS platform_select_policy ON platform_settings');
  await knex.raw('CREATE POLICY platform_select_policy ON platform_settings FOR SELECT USING (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_public_settings_read ON platform_settings');
  await knex.raw(`CREATE POLICY platform_public_settings_read ON platform_settings FOR SELECT USING (key IN ('contact_email','contact_phone','commercial_region','default_trial_days','platform_currency','maintenance_mode','platform_announcement'))`);
  await knex.raw('DROP POLICY IF EXISTS platform_insert_policy ON platform_settings');
  await knex.raw('CREATE POLICY platform_insert_policy ON platform_settings FOR INSERT WITH CHECK (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_update_policy ON platform_settings');
  await knex.raw('CREATE POLICY platform_update_policy ON platform_settings FOR UPDATE USING (app_is_super_admin() OR app_bypass_rls()) WITH CHECK (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_delete_policy ON platform_settings');
  await knex.raw('CREATE POLICY platform_delete_policy ON platform_settings FOR DELETE USING (app_is_super_admin() OR app_bypass_rls())');

  await knex.raw('DROP POLICY IF EXISTS platform_select_policy ON contact_leads');
  await knex.raw('CREATE POLICY platform_select_policy ON contact_leads FOR SELECT USING (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_insert_policy ON contact_leads');
  await knex.raw('CREATE POLICY platform_insert_policy ON contact_leads FOR INSERT WITH CHECK (true)');
  await knex.raw('DROP POLICY IF EXISTS platform_update_policy ON contact_leads');
  await knex.raw('CREATE POLICY platform_update_policy ON contact_leads FOR UPDATE USING (app_is_super_admin() OR app_bypass_rls()) WITH CHECK (app_is_super_admin() OR app_bypass_rls())');
  await knex.raw('DROP POLICY IF EXISTS platform_delete_policy ON contact_leads');
  await knex.raw('CREATE POLICY platform_delete_policy ON contact_leads FOR DELETE USING (app_is_super_admin() OR app_bypass_rls())');

  for (const tbl of ['cron_job_runs', 'rate_limit_buckets']) {
    await knex.raw(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE "${tbl}" FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS internal_platform_only ON "${tbl}"`);
    await knex.raw(`CREATE POLICY internal_platform_only ON "${tbl}" FOR ALL USING (app_is_super_admin() OR app_bypass_rls()) WITH CHECK (app_is_super_admin() OR app_bypass_rls())`);
  }

  // Lectures publiques minimales (annuaire réservations & vitrine Click & Collect)
  await knex.raw(`CREATE POLICY public_reservation_directory_read ON restaurants FOR SELECT USING (deleted_at IS NULL AND status IN ('ACTIVE', 'TRIAL') AND COALESCE(reservation_enabled, 1) = 1)`);
  await knex.raw(`CREATE POLICY public_storefront_directory_read ON restaurants FOR SELECT USING (deleted_at IS NULL AND status IN ('ACTIVE', 'TRIAL') AND COALESCE(storefront_enabled, 1) = 1)`);
  await knex.raw(`CREATE POLICY public_reservation_table_count_read ON dining_tables FOR SELECT USING (EXISTS (SELECT 1 FROM restaurants r WHERE r.id = dining_tables.restaurant_id AND r.deleted_at IS NULL AND r.status IN ('ACTIVE', 'TRIAL') AND COALESCE(r.reservation_enabled, 1) = 1))`);
  await knex.raw(`CREATE POLICY public_storefront_menu_categories_read ON menu_categories FOR SELECT USING (active = 1 AND EXISTS (SELECT 1 FROM restaurants r WHERE r.id = menu_categories.restaurant_id AND r.deleted_at IS NULL AND r.status IN ('ACTIVE', 'TRIAL') AND COALESCE(r.storefront_enabled, 1) = 1))`);
  await knex.raw(`CREATE POLICY public_storefront_menu_items_read ON menu_items FOR SELECT USING (available = 1 AND EXISTS (SELECT 1 FROM restaurants r WHERE r.id = menu_items.restaurant_id AND r.deleted_at IS NULL AND r.status IN ('ACTIVE', 'TRIAL') AND COALESCE(r.storefront_enabled, 1) = 1))`);
  await knex.raw(`CREATE POLICY public_reservation_review_summary_read ON customer_reviews FOR SELECT USING (EXISTS (SELECT 1 FROM restaurants r WHERE r.id = customer_reviews.restaurant_id AND r.deleted_at IS NULL AND r.status IN ('ACTIVE', 'TRIAL') AND COALESCE(r.reservation_enabled, 1) = 1))`);
  await knex.raw(`CREATE POLICY public_storefront_reviews_read ON customer_reviews FOR SELECT USING (EXISTS (SELECT 1 FROM restaurants r WHERE r.id = customer_reviews.restaurant_id AND r.deleted_at IS NULL AND r.status IN ('ACTIVE', 'TRIAL') AND COALESCE(r.storefront_enabled, 1) = 1))`);
}

export async function down(knex: Knex): Promise<void> {
  for (const tbl of [...ORDERED_TABLES].reverse()) {
    await knex.schema.dropTableIfExists(tbl);
  }
  if (getDbClientType(knex) === 'pg') {
    await knex.raw('DROP FUNCTION IF EXISTS public.app_is_super_admin()');
    await knex.raw('DROP FUNCTION IF EXISTS public.app_bypass_rls()');
    await knex.raw('DROP FUNCTION IF EXISTS public.app_current_tenant_id()');
  }
}
