# Fixed Assets API

The Company Workspace register records acquisitions, locations, asset classes and useful lives. A class configures a general journal, cost and accumulated-depreciation accounts, depreciation expense and the disposal result account. A class configured for revaluation also needs distinct reserve and revaluation result accounts.

Routes are relative to `/api/v1/workspace/tenants/{tenantId}/companies/{companyId}/fixed-assets`. Financial actions require the fixed-assets posting grant, standard accounting posting access, an open fiscal period and active posting accounts. Register operators can record acquisitions, transfers and maintenance within their grants.

| Method and route | Behavior |
| --- | --- |
| GET `/setup` | Returns permitted locations, classes, branches and posting setup. |
| POST `/categories` | Configures an asset class with ledger mappings. |
| POST `/locations` | Creates a location in a permitted branch. |
| GET `/records?page={page}&categoryId={id}&locationId={id}` | Lists authorized assets with optional category and location filters. |
| GET `/records/{id}` | Returns the asset, book value, activity, linked ledger entries and future depreciation schedule. |
| POST `/records` | Registers an acquisition and records its cost, residual value, useful life and source reference. |
| PATCH `/records/{id}/capitalize` | Places the asset in service and posts its cost against the selected clearing or liability account. |
| PATCH `/records/{id}/depreciate` | Posts straight-line depreciation through the supplied date within one fiscal period. |
| PATCH `/records/{id}/transfer` | Records a location change when the current and destination branches both permit it. |
| PATCH `/records/{id}/maintenance` | Records maintenance details and expense reference for the register. Financial expense is posted through the normal purchasing or accounting workflow. |
| PATCH `/records/{id}/dispose` | Derecognizes cost and accumulated depreciation and posts the gain or loss. For a sale, supply proceeds and an eligible asset account. |
| POST `/revaluations` | Revalues the full in-service class in one transaction, including any revised residual values. Only configured revaluation classes are eligible. |

Lifecycle actions use an ISO business date, reference and UUID idempotency key. Amounts use decimal strings in company currency. Depreciation accrues by calendar day over the configured useful life. The rounded cumulative charge determines each posting and the final charge leaves the configured residual value. An asset must be depreciated through the applicable period before revaluation or disposal.

Revaluation eliminates accumulated depreciation against the asset's gross value, applies the new fair value and starts a schedule over the remaining useful life. The posting tracks previous revaluation losses and reserve by asset to determine the accounts for increases and decreases. The register requires a value for every in-service member of the class. The implementation uses the revaluation and derecognition principles described in IAS 16. [IAS 16 Property, Plant and Equipment](https://www.ifrs.org/issued-standards/list-of-standards/ias-16-property-plant-and-equipment/)

Each asset posting records its event and ledger entry in one transaction. The general ledger reversal endpoint rejects direct reversals of fixed-asset entries, preserving the register-to-ledger link.
