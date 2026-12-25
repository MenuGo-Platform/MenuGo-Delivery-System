# Session 4 — driver trip map and delivery milestones UI

- Added a native `react-native-maps` view to the active driver assignment screen.
- The map displays the driver's live GPS position plus pickup/drop-off markers when the saved address snapshots include valid latitude/longitude fields.
- Added a dashed approximate connector between available points. This is explicitly not turn-by-turn road routing; no routing provider/API is configured in this repository.
- Wired the existing milestone RPC to the driver's pre-pickup departure/arrival actions and customer-arrival action.
- Added a driver-facing failed-delivery reason selector and records `delivery_failed` with the selected reason and timestamp through the existing RPC.
- Preserved the existing order status workflow. A failed-delivery event is recorded only; it does not automatically close/cancel the order or stop live tracking pending an agreed operations resolution flow.

## Not completed
- The session 3 Supabase migration must be applied before milestone RPC calls will work in the live project.
- Road routing requires a routing provider and its configuration; the current line is a visual approximation only.
- Standard restaurant pickup markers require coordinates in the restaurant/address data; direct-order pickup uses coordinates from its pickup snapshot.
- No EAS APK build or physical Android device test was run.
