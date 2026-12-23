# Horsehead staff SMS handoff (prepared, not activated)

This change leaves existing website opt-in, provider signature/account/service
validation and STOP/HELP/START handling in place. It adds a private durable
handoff inbox, not a new messaging channel or permission to contact customers.

## Staff workflow

- A verified ordinary inbound text is saved once, and immediately creates one
  durable unread alert for the manager/owner desk. Linked email and text
  automation is paused; prior queued guest sends are skipped; new inbound
  emails still record in the PMS but do not create an automated response.
- Unknown or unconsented numbers are recorded for review only. Receiving a text
  does not itself constitute marketing consent or establish an email identity.
- Scott can view and acknowledge the alert without resuming automation.
  Resuming requires the current latest message, manager/owner session and an
  explicit review checkbox. It does not resume old pending sends, enable
  outbound delivery, infer consent or change a STOP. A new ordinary text
  reopens handoff. Provider START only updates provider SMS consent.
- The optional AlertBadge component displays new alerts on a signed-in
  manager/owner desk (refresh interval 15 seconds). The underlying queue is
  created in the inbound transaction, independent of the email or SMS worker.
- The optional forwarding adapter can send a generic staff alert to an
  explicitly verified and consented manager phone, but only after all live flags and the separate forwarding switch are enabled with approval. It is disabled by default. A durable claim prevents retrying an uncertain submission.
  No guest message content, name, number or email is included in the payload.

## Deployment prerequisites (future approval)

1. Apply migrations/004_sms_handoff.sql before deploying the SMS preparation
   code. The migration grants private table read/insert/update only to the PMS
   runtime; no guest/public grants. Verify that existing runtime table privileges
   cover venue_sms_contacts, venue_sms_messages, venue_jobs, venue_staff_audit
   and sequence, venue_activity, venue_leads before enabling webhook traffic.
2. Keep HORSEHEAD_SEND_MODE=shadow, HORSEHEAD_SMS_MODE=shadow and the SMS webhook
   disabled until account onboarding and testing are specifically authorized.
3. Twilio requires the actual verified account and service, approved sender or
   messaging registration as applicable, a signed HTTPS webhook with correct
   origin, documented consent, and signed status callbacks. Use synthetic test
   numbers or an explicitly authorized internal recipient for validation only.
4. The live worker must not activate until Scott’s destination and consent,
   communication templates/timing, opt-out handling, failure recovery, quota
   and cost are reviewed. Set HORSEHEAD_SMS_FORWARD_MODE=live, HORSEHEAD_SMS_FORWARD_SCOTT_PHONE, HORSEHEAD_SMS_FORWARD_VERIFIED=true, HORSEHEAD_SMS_FORWARD_CONSENTED=true, HORSEHEAD_SMS_FORWARD_ACTIVATED_AT (UTC instant) and HORSEHEAD_SMS_FORWARD_DESK_ORIGIN only after explicit approval; the adapter never replays earlier alerts. The alert contains a secure desk link, not guest text or PII. Scott views the actual reply in the PMS; normal replies from his own verified notification number cannot loop.

The worker rechecks handoff and job lease before external send. A provider
submission already accepted before a new text is received cannot be recalled;
review any pre-existing draft or uncertain submission manually. No provider
traffic, migration installation, account setup or customer message was performed
during preparation.
