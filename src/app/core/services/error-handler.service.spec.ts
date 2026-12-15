import { TestBed } from '@angular/core/testing';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { ErrorHandlerService, UserFacingError } from './error-handler.service';
import { SnackbarService } from './snackbar.service';

describe('ErrorHandlerService', () => {
  let service: ErrorHandlerService;
  let snackbar: { error: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    snackbar = { error: vi.fn() };
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: {
            en: {
              errors: {
                generic: 'Something went wrong',
                tryAgain: 'Please try again.',
                offline: 'Check your connection and try again.',
                sessionExpired: 'Your session has expired. Sign in again.',
              },
            },
          },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [ErrorHandlerService, { provide: SnackbarService, useValue: snackbar }],
    });
    service = TestBed.inject(ErrorHandlerService);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('says what failed and never shows raw server text', () => {
    service.handle({ message: 'down', code: '', details: '', hint: '' }, 'Failed to load profile');

    expect(snackbar.error).toHaveBeenCalledWith('Failed to load profile. Please try again.');
  });

  it.each([
    ['duplicate key value violates unique constraint "inventory_pkey"'],
    ['relation "public.users" does not exist'],
    ['Request failed with status code 500'],
  ])('keeps technical text out of the toast: %s', message => {
    service.handle(new Error(message), 'Failed to save');

    expect(snackbar.error).toHaveBeenCalledWith('Failed to save. Please try again.');
    expect(console.error).toHaveBeenCalledWith('[Failed to save]', expect.any(Error));
  });

  it('suggests checking the connection when the request never reached the server', () => {
    service.handle(new TypeError('Failed to fetch'), 'Failed to load recipes');

    expect(snackbar.error).toHaveBeenCalledWith('Failed to load recipes. Check your connection and try again.');
  });

  it('asks the user to sign in again when the session has expired', () => {
    service.handle({ message: 'JWT expired', code: 'PGRST301' }, 'Failed to sync');

    expect(snackbar.error).toHaveBeenCalledWith('Failed to sync. Your session has expired. Sign in again.');
  });

  it('shows messages our database functions wrote for users', () => {
    service.handle({ message: 'That person is already a member', code: '23505' }, 'Failed to send invitation');

    expect(snackbar.error).toHaveBeenCalledWith('Failed to send invitation. That person is already a member');
  });

  it('shows errors the app marks as user-facing', () => {
    service.handle(new UserFacingError('Pick a date in the future.'), 'Failed to add meal');

    expect(snackbar.error).toHaveBeenCalledWith('Failed to add meal. Pick a date in the future.');
  });

  it('falls back to a generic headline without a context', () => {
    service.handle({});

    expect(snackbar.error).toHaveBeenCalledWith('Something went wrong. Please try again.');
  });

  it('falls back to English before translations have loaded', () => {
    const transloco = TestBed.inject(TranslocoService);
    vi.spyOn(transloco, 'translate').mockImplementation(key => key as string);

    expect(service.userMessage(new Error('x'))).toBe('Something went wrong. Please try again.');
  });

  it('does not double the full stop when the context already ends with one', () => {
    expect(service.userMessage(new Error('x'), 'Could not save.')).toBe('Could not save. Please try again.');
  });

  it('uses a custom message while logging the original error', () => {
    const error = new Error('secret technical detail');

    service.handleWithMessage(error, 'Could not save', 'Save');

    expect(snackbar.error).toHaveBeenCalledWith('Could not save');
    expect(console.error).toHaveBeenCalledWith('[Save]', error);
  });
});
