# MenuGo — Session 1 changelog

## Implemented
- Added a registration-role choice in the customer site's account dialog: Customer or Driver.
- Customer selection continues to the existing customer registration form.
- Driver selection opens the existing independent driver app using its `deliverydriver://?mode=register` deep link.
- The driver app now reads the registration intent from the incoming deep link and opens its registration mode.
- Added a bell control and expandable in-app notification list to the customer website.
- Removed the old customer notification-preferences panel from the page; customer-facing SMS, email and WhatsApp preference controls are no longer displayed.
- Added a manager notification bell with unread count and expandable staff notification list.
- Manager notifications can open the relevant existing section when the notification payload identifies a support ticket, driver application, or order.
- Added a Supabase migration that creates an in-app notification for active owner/admin/operations users when a driver application is submitted.

## Preserved
- Existing customer sign-in and customer registration implementation.
- Existing driver app authentication and application workflow.
- Existing manager notification center and notification records.
- Existing database data and all prior migrations.

## Deployment note
Apply `supabase/migrations/20261208004100_session1_admin_driver_application_notifications.sql` after the existing migrations before expecting new driver-application alerts in the manager bell. No database changes were executed against the live Supabase project.
