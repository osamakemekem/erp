# P23 manufacturing

The full local `pnpm verify` gate passed with 48 migrations in each ERP schema, six Jest tests, three ETA fixtures, 11 builds, 23 browser tests, 17 API tests and BullMQ readiness. Prisma found no drift in either schema.

The manufacturing workspace supports branch production profiles and work centers, versioned multi-level BOMs, scheduled operations, material requirements planning and work orders. Orders use dedicated stock reservations across partial consumption and settle actual material, labor and overhead into WIP. Quality inspections control receipt, and the receipt records finished and by-product stock through Inventory, including lot or serial tracking when configured. Closing releases unused reservations and posts remaining WIP variance to the configured scrap account.

The local production fixture consumed EGP 100 in materials, posted EGP 90 in labor and EGP 45 in overhead and recorded EGP 10 of material waste separately. Two traced partial receipts put EGP 211.50 into finished goods and EGP 23.50 into by-products, with EGP 70 of raw stock remaining and zero WIP. The fixture also verified BOM cycle prevention, capacity conflicts, planner scope, reservation ownership and rejection of output that failed inspection. [Manufacturing API](api/MANUFACTURING.md)
