# Session 05 verification checklist

Run against a disposable Supabase project after applying migrations 01–05:

- [ ] An anonymous visitor can list active restaurants.
- [ ] An anonymous visitor can read active categories and available products for an active restaurant.
- [ ] An anonymous visitor cannot read categories/products belonging to a pending, rejected, paused, or suspended restaurant.
- [ ] An anonymous visitor cannot read inactive categories, unavailable products, or unavailable option values.
- [ ] A restaurant member can add a category only to a restaurant they manage and which is active.
- [ ] A restaurant member can create/update a product only for a restaurant they manage and which is active.
- [ ] A product cannot reference a category belonging to a different restaurant.
- [ ] A required option group cannot have zero minimum selections.
- [ ] A single-choice option group cannot have a maximum greater than one.
- [ ] Option surcharges cannot be negative.
- [ ] Restaurant image upload succeeds under `<restaurant-uuid>/...` for a member of that restaurant.
- [ ] Image upload fails for a user who is not a member of that restaurant.
- [ ] Uploaded public menu images can be displayed by anonymous customers.
- [ ] Product and option prices are entered and displayed as whole Syrian pounds (SYP).
- [ ] Customer-side cart preview correctly totals base prices plus selected option surcharges; no order is written by this preview.

These checks are a manual integration checklist, not evidence that a live Supabase project has already been tested.
