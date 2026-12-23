# Native CRM source reconciliation

The private CRM is a review surface. An imported source profile does **not** represent a verified unique individual or authorization to contact them.

## Migration

Run `docs/sql/crm-source-linkage.sql` only after verifying the existing private PMS schema, VenueX/Hostaway archives and Outlook capture schema. Take a production database backup and check current source counts first. The migration is transactional and idempotent for unchanged source records. It maps exact legacy lead IDs and exact imported Hostaway stays (not generic calendar blocks). It never copies source email or phone into native customer contact fields, changes payments or calendar state, or sends messages. Existing customer links are preserved.

Consolidation requires exact normalized name, direct non-relay email and valid matching phone, with no contradictory or missing evidence sharing either contact field. All other sources remain distinct provisional profiles. Outlook captures, including those with a possible contact address, stay unassigned CRM review records, and historical tours receive a profile only when the unique and corroborated lead match can be demonstrated. Source lineage is retained. Live venue lead/tour mirrors use stable original IDs; new inquiry rows are always review and automation off.

On the Dec 23 production read-only snapshot, 2,233 legacy lead rows and 378 exact reservations gave 2,611 eligible source profiles; zero qualified for automatic cross-source consolidation. This is an inventory of source records, not a unique-people count. Six recent Outlook captures lacked reply addresses and require review. Recount before deployment; this snapshot does not certify financial reconciliation.

## Verification

The `CRM source reconciliation` PR workflow runs SQL fixture setup, migration twice and assertions against PostgreSQL 16. After authorized deployment, confirm aggregate counts, review the owner-only /operations/contacts screen, verify non-owner redirect, and sample exact source lineage. Do not infer consent or identity from the raw archive. Preserve source records and existing links when repairing discrepancies; never bulk-delete customers or blindly undo a live mapping. Disable source triggers if a defect is discovered, then review exact affected records against the backup.

This does not replace the existing owner contact history, financial reconciliation, Outlook inbox, or native tour workflow.
