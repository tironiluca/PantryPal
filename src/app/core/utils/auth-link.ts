/** What the address says after Google, GitHub or a link in an email sent the user back to the app. */
export interface AuthLink {
  /** The link signs somebody in. */
  signsIn: boolean;
  /** Why it does not: a key under `auth.errors`. The text in the address is not shown, as anybody can write a link. */
  error: 'linkExpired' | 'signInNotCompleted' | null;
}

export function readAuthLink(href: string): AuthLink {
  const url = new URL(href);
  // Supabase answers after the "#", and sometimes in the query as well.
  const answers = [new URLSearchParams(url.hash.slice(1)), url.searchParams];
  const has = (name: string) => answers.some(params => params.has(name));

  if (has('error') || has('error_code')) {
    const expired = answers.some(params => params.get('error_code') === 'otp_expired');
    return { signsIn: false, error: expired ? 'linkExpired' : 'signInNotCompleted' };
  }
  return { signsIn: has('access_token'), error: null };
}
