# AnyRyde testing accounts

- Use the existing owner driver account `sroy@prologixsa.com` for owner-directed manual testing, Stripe sandbox onboarding, communications testing, and TestFlight acceptance. Preserve its Firebase UID, password, profile, vehicles, documents, permissions, ride history, and earnings history.
- Synthetic integration accounts are for automated tests when isolation is useful. Do not ask the owner to sign into them or retrieve their generated passwords for manual testing.
- Keep Stripe sandbox connected accounts tied to their own Firebase UIDs. Never transfer a synthetic account's connection to the owner account.
- Keep live payments and public registration disabled unless the owner expressly authorizes a change.

# Administration design standard

Administrative analytics workspaces must use responsive, compact KPI grids, top-aligned section headings and appropriately sized charts or tables. Use the available viewport effectively. Avoid excessive whitespace, oversized containers and unnecessary scrolling. Validate populated layouts in a browser before declaring UI changes complete.
