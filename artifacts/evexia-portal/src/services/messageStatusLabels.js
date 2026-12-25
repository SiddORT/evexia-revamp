/** Plain-language labels for why a message is not ready or was not sent. */
export const READINESS = {
  template_only: 'Template only — no SMS/WABA delivery for this trigger',
  ready: 'Ready to send', not_assigned: 'Not assigned to an event', template_required: 'No template for this event', template_disabled: 'Template disabled',
  dlt_template_required: 'DLT template ID required', template_approval_metadata_required: 'Approved provider template name and language required',
  configuration_required: 'Channel provider not configured', configuration_invalid: 'Channel configuration invalid', configuration_unreadable: 'Channel configuration unreadable',
  unsupported_provider: 'Provider not supported for this channel', sms_provider_required: 'No SMS provider connected', provider_metadata_required: 'Provider metadata required',
  saved_smtp_missing: 'Saved Email SMTP missing', saved_smtp_unsupported: 'Saved Email SMTP unsupported', saved_smtp_insecure: 'Saved Email SMTP insecure',
  saved_smtp_unavailable: 'Saved Email SMTP unavailable', saved_smtp_invalid: 'Saved Email SMTP invalid',
};
export const CATEGORY = { ...READINESS, missing_recipient: 'No contact saved for the recipient', invalid_recipient: 'Saved contact is not usable',
  recipient_unavailable: 'Recipient account is unavailable', recipient_unreadable: 'Recipient contact could not be read',
  duplicate_destination: 'Same address already used for this event', configuration_or_template_changed: 'Sender or template changed before sending',
  order_cancelled: 'Order was cancelled', balance_settled: 'Balance was already settled', booster_stopped: 'Next dose no longer due',
  appointment_changed: 'Appointment changed', transport_interrupted: 'Sending was interrupted' };
