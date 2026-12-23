import { readAuthLink } from './auth-link';

describe('readAuthLink', () => {
  it.each([
    ['https://app.test/home', false, null],
    ['https://app.test/home#section', false, null],
    [
      'https://app.test/home#access_token=a&refresh_token=b&token_type=bearer&expires_in=3600',
      true,
      null,
    ],
    [
      'https://app.test/home#error=access_denied&error_description=Denied',
      false,
      'signInNotCompleted',
    ],
    [
      'https://app.test/home?error=server_error&error_code=unexpected_failure',
      false,
      'signInNotCompleted',
    ],
    ['https://app.test/#error=access_denied&error_code=otp_expired', false, 'linkExpired'],
  ])('%s', (href, signsIn, error) => {
    expect(readAuthLink(href)).toEqual({ signsIn, error });
  });
});
