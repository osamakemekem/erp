# P07 scope and verification

Implement company-scoped contacts and catalog records for sales, purchases and inventory. A contact can be both a customer and a supplier. Preserve addresses, contact people, payment terms, credit settings and control-account references. Support categories, units, product conversions, price lists, barcodes, tax mapping and separate stockable and service product types.

Use database constraints for consistency across tenant and company boundaries, including scoped foreign keys and unique identifiers. Archive referenced records to preserve history. Later business documents must take their own snapshots of master data. Provide permission-aware management screens with searchable, paginated records and validated forms. If CSV import is introduced, verify preview validation, scoped references, formula safety and atomic application before making it available.

Verify permissions, direct database isolation, same-company references, identifier uniqueness, archived-reference behavior and product type constraints through the API and browser. Complete the P06 verification gate before changing P07 implementation files.
