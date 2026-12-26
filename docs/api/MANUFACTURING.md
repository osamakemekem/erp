# Manufacturing API

Company routes are relative to `/workspace/tenants/{tenantId}/companies/{companyId}/manufacturing`. Mutations use the company session and CSRF protection. Planning access and manufacturing posting are scoped by company and branch. Posting also requires Inventory and Accounting permissions.

| Method and route | Operation |
| --- | --- |
| `GET /setup` | Load available branches, profiles, work centers and product options. |
| `POST /profiles` | Create a branch production profile that links the warehouses, journal, WIP, scrap, labor and overhead accounts. |
| `POST /centers`, `PATCH /centers/{id}` | Configure work-center capacity and hourly rates. |
| `GET /boms`, `POST /boms` | List bills of materials or create a version for an output product. |
| `POST /boms/{id}/lines`, `POST /boms/{id}/routing` | Add a material, by-product or routing operation to a draft. |
| `PATCH /boms/{id}/{resource}/{record}/remove`, `PATCH /boms/{id}/activate` | Remove a draft `line` or `routing` record, or activate an acyclic BOM version. |
| `GET /boms/{id}/plan?profileId={id}&target={quantity}` | Expand nested requirements and compare them with available branch stock. |
| `GET /orders`, `POST /orders`, `GET /orders/{id}` | List, create and inspect production orders. |
| `PATCH /orders/{id}/schedule`, `PATCH /orders/{id}/release` | Schedule draft operations and check work-center capacity at release. |
| `POST /orders/{id}/reservations`, `POST /orders/{id}/consumption`, `POST /orders/{id}/waste` | Reserve planned materials, consume reserved stock and record physical waste. |
| `POST /orders/{id}/work`, `POST /orders/{id}/inspections`, `POST /orders/{id}/output` | Post actual work, record inspections and receive finished and by-product stock in batches. |
| `PATCH /orders/{id}/close`, `PATCH /orders/{id}/cancel` | Close completed production or cancel an eligible order. |

Production events use idempotency keys and keep their links to inventory movements and ledger journals. Material cost comes from Inventory valuation. Labor and overhead use the order's rate snapshots. A required inspection must pass before receipt, and tracked outputs use Inventory lot or serial inputs. Each receipt uses the recorded batch cost and the BOM's by-product allocation. Closing releases unused reservations and posts any remaining WIP variance to the configured scrap account.
