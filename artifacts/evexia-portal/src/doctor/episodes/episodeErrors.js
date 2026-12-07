// Only transport-owned, allowlisted wording reaches lookup feedback.
export function episodeReadError(error) {
  if (error?.code === 'episode_activation_pending') {
    return 'Episodes are not activated yet. Ask an administrator to review Episode persistence activation, then Retry. Your draft is kept.';
  }
  if (error?.code === 'episode_storage') {
    return 'Episode persistence is unavailable or incomplete. Ask an administrator to review the service, then Retry. Your draft is kept.';
  }
  if (error?.code === 'episode_choice_limit') {
    return 'These choices exceed the safe lookup limit. Ask an administrator to review the directory. No empty result has been assumed.';
  }
  if (error?.status === 401) return 'Your Doctor session needs verification. Use the session retry, then retry these choices. Your draft is kept.';
  if (error?.status === 403 || error?.status === 404) return 'Unavailable for your current Doctor and Patient assignment. Retry after the assignment is reviewed.';
  if (error?.status === 503) return 'Episodes are temporarily unavailable. Ask an administrator to review service availability, then Retry. Your draft is kept.';
  return 'Episodes could not be loaded. Check your connection and Retry. No empty result has been assumed; your draft is kept.';
}
