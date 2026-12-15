# MenuGo Driver — Session 3 changelog

## Base archive
- Based on `MenuGo-Delivery-System-Session2-Updated.zip`.
- Kept the existing Expo app, Supabase integration, tracking task, maps, notifications, and migrations.

## Implemented
- When the driver accepts an offer, the app now immediately records the `accepted` delivery milestone through `driver_record_delivery_milestone`.
- If the assignment acceptance succeeds but the milestone RPC fails, the UI reports that partial result clearly rather than implying the event was saved.
- Added a Google Maps directions handoff from the active assignment: it opens directions to the pickup destination while the order is `assigned`, and to the customer after pickup. The app uses the saved pickup/customer address text and does not claim to provide in-app turn-by-turn navigation.
- Kept the existing live-location lifecycle: tracking is associated with an accepted assignment and stopped when the active assignment is removed/completed.
- Kept push and email notification preferences; SMS and WhatsApp are not offered as driver notification channels.
- Preserved the existing delivery status RPC and the existing milestone migration; no order-status constraints or production data were changed.

## Existing functionality confirmed in source
- Driver map markers for current driver location, direct-delivery pickup coordinates when present, and customer drop-off coordinates when present.
- Approximate connecting line is explicitly labelled as approximate, not road routing.
- Manual milestone actions exist for heading to pickup, pickup arrival, customer arrival, and delivery failure with a required reason.
- Main status transitions record pickup, heading-to-customer, and delivered events after the core status RPC.

## Not completed / limitations
- The migration `20261211004300_session3_delivery_milestones.sql` remains source-only and has NOT been applied to the live Supabase project in this session.
- Google Maps handoff requires a maps-capable app/browser and a usable destination address; it is not embedded road navigation.
- `delivery_failed` currently records a reason/timestamp event only; it does not close or cancel the order. The existing core status RPC has no failure transition, and this session deliberately did not invent one.
- The full milestone history is not yet displayed as a timeline in the driver UI.
- No EAS APK build, Android physical-device test, or live Supabase RPC/RLS test was performed.
