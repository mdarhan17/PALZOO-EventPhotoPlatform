# Privacy and biometrics

This describes what the code does. It is not legal advice: have a lawyer check it against the DPDP Act 2023 and its Rules, and GDPR or US state biometric laws if you serve people there.

1. Face search is off for every new event. While off, no template is computed.
2. When an organiser turns it on, templates are made for faces in that event's photos, **including people who haven't agreed to anything**. They carry no name, are encrypted, and are never shown to anyone, but they are still biometric data. Tell guests on the invitation and at the venue, and get advice on whether notice is enough where you operate.
3. A guest agrees for one event, chooses how long to keep the template, then sends a selfie. The image is discarded in memory.
   Searching several events at once works the same way: nothing is ticked in advance, each event gets its own consent record and template, and every event is checked before the selfie is processed.
4. Matches are visible only to that person. No endpoint returns someone else's.
5. Deleting removes template, matches and consent at once. Turning the feature off, or deleting the event, removes every template for the event.
6. Templates use AES-256-GCM with `BIOMETRIC_KEY`. Keep it in a secrets manager. Losing it makes templates unreadable; changing it means rebuilding them.
7. Consent, withdrawal and searches are written to the audit log.

The app doesn't check age. Weddings and birthdays have children in them: decide your policy before launch.

Original files keep their metadata, which can include GPS location. The app doesn't read or show location, but anyone who downloads an original gets it.
