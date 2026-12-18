# Operational Data Cleanup Script

`scripts/cleanup-operational-data.py` resets a **Development** or **UAT** environment to a clean operational baseline while preserving the protected Super Admin account and system settings.

## What is removed
- Master catalogues (`zones`, `headquarters`, `headquarter_areas`, `storage_locations`, `product_categories`, `product_category_tags`, `allergen_products`, `combo_products`, `vendors`, `courier_partners`, `designations`, `hsn_mappings`, `languages`, `symptoms`) and master-dependent setting rows (`immunotherapy_dilution_material`, `immunotherapy_extract_settings`, `it_combination_*`, `quantity_precision_locations/snapshots/thresholds`)
- MR, Doctor, and Patient directories, accounts, assignments, opening balances, sales targets, achievement history, and follow-ups
- Allergy scheduling, clinical results/reports, Doctor episodes, and Doctor Spotlight records
- Orders (`immunotherapy`, `kits`, `lupin`, `spt`), drafts, attachments, generated order documents, cancellations, and free-kit usage
- Settlements, credit notes, procurement (`purchase_orders`, `purchase_receipts`), and all inventory/opening-stock/in-house-stock/expiry/finished-unit ledgers
- Non-Super-Admin staff accounts, non-Super-Admin identifier reservations, and custom roles
- Sessions, login attempts, audit/activity logs, download logs/grants, email attempts, and notification/low-stock run logs
- Numbering sequences and batch counters (`pr_batch_counters`, `immunotherapy_batch_counters`) reset to their initial values
- Operational uploaded files (`patients/`, `mrs/`, `kits/`, `lupin/`, `orders/immunotherapy/`, `staging/immunotherapy/`, `episodes/`, `spotlight/`, `allergy/`) removed from the configured local or S3 storage backend **after** the database transaction commits

## What is preserved
- The protected Super Admin account (`users` where `is_protected_system_admin = true`) and its `account_identifier_reservations`
- Schema version (`alembic_version`) and cryptographic/runtime singletons (`account_crypto_state`, `directory_crypto_stage`, `doctor_download_history_epoch`)
- Communication/SMTP configurations and channels, email/order/expiry templates, domain/hostname policies, GST settings/revisions, invoice settings revisions/requests, free-kit policy, low-stock settings/schedule, PR batch settings, and quantity precision boundary (with non-Super-Admin actor FKs reassigned to Super Admin)
- Stellergo library database rows (`stellergo_allergens`, `stellergo_templates`) and storage files (`stellergo/`, `invoice-settings/`)

## Usage

### 1. Read-only dry run (default)
Always run a dry run first to inspect the target database fingerprint, row counts, sequences, and storage objects:

```sh
python3 -B scripts/cleanup-operational-data.py
```

Add `--json` for machine-readable output.

### 2. Execute against Development (`APP_ENV=development`)
```sh
python3 -B scripts/cleanup-operational-data.py \
  --execute \
  --confirm-database-fingerprint <fingerprint-from-dry-run>
```

### 3. Execute against UAT (`APP_ENV=production`)
Targets running with `APP_ENV=production` are blocked by default and require explicit UAT confirmation matching both the fingerprint and the connected database name:

```sh
python3 -B scripts/cleanup-operational-data.py \
  --execute \
  --confirm-database-fingerprint <fingerprint-from-dry-run> \
  --allow-uat \
  --confirm-uat-target <current-database-name>
```

## Safety guards
- Fails closed if any unclassified table or sequence exists in the `public` schema.
- Fails closed if the protected Super Admin account is missing, inactive, or not unique.
- Runs all database updates, deletions, trigger disable/re-enable, and sequence resets inside a single atomic transaction; rolls back completely on any error.
- Deletes operational storage objects only after the database transaction commits, and explicitly refuses any key under `stellergo/` or `invoice-settings/`.
