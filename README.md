# room-booking

Open `/?mode=presentation` to present the Available, Starting soon, In use, Break, and Extend meeting scenarios. This mode uses fixed demo statuses with the normal room schedule and booking screens; Outlook sign-in is required to use those live features.

Selecting Starting soon starts a five-minute countdown to In Use. Check-in is available from five minutes before the demo meeting start until five minutes after.

To demonstrate occupancy-based auto-check-in and auto-cancellation in Starting soon or In Use, run `/?mode=camera` on the camera device with camera permission and Supabase configured. Presentation mode reads the room's occupancy state from Supabase; after auto-check-in, five minutes continuously unoccupied simulates cancellation locally without deleting an Outlook event.
