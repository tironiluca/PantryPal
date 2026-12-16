import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { SnackbarService } from './snackbar.service';

/**
 * Messages raised by our own database functions (`RAISE EXCEPTION` in
 * supabase/migrations/004_*.sql), with the key of their translation. They are
 * written for people, so they may be shown. Any other server or library text
 * stays in the console: it can be technical ("duplicate key value violates…")
 * or meaningless ("down").
 */
export const USER_FACING_SERVER_MESSAGES: ReadonlyMap<string, string> = new Map([
  ['Enter a valid email address', 'errors.server.invalidEmail'],
  ['Household name must be 1-100 characters', 'errors.server.householdNameLength'],
  ['Invitation not found or already used', 'errors.server.invitationNotFound'],
  ['Leave your current household before joining another', 'errors.server.leaveHouseholdFirst'],
  ['Only the household owner can remove other members', 'errors.server.ownerOnly'],
  ['That person is already a member', 'errors.server.alreadyMember'],
  ['That person is not a member', 'errors.server.notMember'],
  ['You already belong to a household', 'errors.server.alreadyInHousehold'],
  ['You are not in a household', 'errors.server.notInHousehold'],
]);

/**
 * An error the app wrote for the user. `key` is its translation; the English
 * `message` is what the console shows.
 */
export class UserFacingError extends Error {
  override name = 'UserFacingError';

  constructor(
    message: string,
    readonly key?: string,
    readonly params?: Record<string, unknown>
  ) {
    super(message);
  }
}

type Reason = 'offline' | 'sessionExpired' | 'tryAgain';

/** English text for when translations have not loaded yet (an error during startup). */
const FALLBACK: Record<'generic' | Reason, string> = {
  generic: 'Something went wrong',
  tryAgain: 'Please try again.',
  offline: 'Check your connection and try again.',
  sessionExpired: 'Your session has expired. Sign in again.',
};

@Injectable({ providedIn: 'root' })
export class ErrorHandlerService {
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);

  /**
   * Log the error and tell the user what failed (U3).
   *
   * The toast is "<context>. <detail>": the context names what failed
   * ("Failed to load profile"), and the detail is either a message written for
   * users or a short translated hint (offline, session expired, try again).
   * Raw server and library text never reaches the toast.
   */
  handle(error: unknown, context?: string): void {
    console.error(context ? `[${context}]` : '', error);
    this.snackbar.error(this.userMessage(error, context));
  }

  /** Log the error and show a message the caller chose. */
  handleWithMessage(error: unknown, userMessage: string, context?: string): void {
    console.error(context ? `[${context}]` : '', error);
    this.snackbar.error(userMessage);
  }

  /** The text `handle()` shows. Exposed for tests and for callers that render errors inline. */
  userMessage(error: unknown, context?: string): string {
    const headline = (context ?? this.text('generic')).replace(/[.\s]+$/, '');
    return `${headline}. ${this.detail(error)}`;
  }

  /** Just the detail: a message written for users, or a translated hint. For inline errors. */
  detail(error: unknown): string {
    return this.safeDetail(error) ?? this.text(this.reason(error));
  }

  private text(key: keyof typeof FALLBACK): string {
    const translated = this.transloco.translate(`errors.${key}`);
    return translated && translated !== `errors.${key}` ? translated : FALLBACK[key];
  }

  /** A message that may be shown as is, or null. */
  private safeDetail(error: unknown): string | null {
    if (error instanceof UserFacingError) {
      return error.key ? this.translated(error.key, error.params, error.message) : error.message;
    }
    const message = messageOf(error);
    const key = message ? USER_FACING_SERVER_MESSAGES.get(message) : undefined;
    return key ? this.translated(key, undefined, message!) : null;
  }

  private translated(key: string, params: Record<string, unknown> | undefined, fallback: string): string {
    const text = this.transloco.translate(key, params);
    return text && text !== key ? text : fallback;
  }

  private reason(error: unknown): Reason {
    const message = (messageOf(error) ?? '').toLowerCase();
    const status = Number((error as { status?: unknown } | null)?.status ?? NaN);
    const code = String((error as { code?: unknown } | null)?.code ?? '');
    const name = String((error as { name?: unknown } | null)?.name ?? '');

    const offline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      status === 0 ||
      /failed to fetch|networkerror|load failed|network request failed/.test(message) ||
      /FetchError$/.test(name);
    if (offline) return 'offline';

    const sessionExpired =
      status === 401 ||
      code === 'PGRST301' ||
      name === 'AuthSessionMissingError' ||
      /jwt expired|not authenticated|invalid jwt/.test(message);
    if (sessionExpired) return 'sessionExpired';

    return 'tryAgain';
  }

  /** Log an info message (for debugging). */
  logInfo(message: string, context?: string): void {
    console.log(context ? `[${context}]` : '', message);
  }

  /** Log a warning. */
  logWarning(message: string, context?: string): void {
    console.warn(context ? `[${context}]` : '', message);
  }
}

function messageOf(error: unknown): string | null {
  if (typeof error === 'string') return error;
  const candidate = error as { message?: unknown; error?: { message?: unknown } } | null;
  const message = candidate?.error?.message ?? candidate?.message;
  return typeof message === 'string' ? message : null;
}
