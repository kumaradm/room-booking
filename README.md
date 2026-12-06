# room-booking

## Booking permissions

Creating bookings directly in a room calendar requires the delegated Microsoft Graph
`Calendars.ReadWrite.Shared` permission and write access for the signed-in user to
that room mailbox's calendar. Direct calendar writes bypass the room mailbox's
normal invitation auto-accept/decline processing; the app checks the room schedule
before creating the event.
