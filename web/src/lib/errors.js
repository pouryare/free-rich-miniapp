/**
 * Map raw server/transport failure text to an i18n key with calm copy.
 * The raw text stays available for logs; the UI shows the mapped key.
 */
export function humanErrorKey(description) {
  const text = String(description || '');
  if (/expired|missing_initdata|missing\b/i.test(text) && /unauthorized/i.test(text)) {
    return 'error.sessionExpired';
  }
  if (/no_bot_token/i.test(text)) return 'error.serverConfig';
  if (/bad_hash|bad_user|no_hash/i.test(text)) return 'error.authFailed';
  if (/unauthorized/i.test(text)) return 'error.authFailed';
  if (/too many blocks|500/i.test(text)) return 'error.tooManyBlocks';
  if (/too long|32,?768/i.test(text)) return 'error.tooLong';
  if (/too much media|50 files/i.test(text)) return 'error.tooMuchMedia';
  if (/administrator/i.test(text)) return 'error.notAdmin';
  if (/cannot access that chat|bot cannot/i.test(text)) return 'error.chatInaccessible';
  if (/no recent message/i.test(text)) return 'error.noLastMessage';
  if (/network|failed to fetch|request failed/i.test(text)) return 'error.network';
  return 'error.generic';
}

/** Whether this failure is worth an automatic-style Retry affordance. */
export function isRetryable(description) {
  const key = humanErrorKey(description);
  return key === 'error.network' || key === 'error.generic';
}
