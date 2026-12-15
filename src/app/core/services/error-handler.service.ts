import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { SnackbarService } from './snackbar.service';

/**
 * Messages raised by our own database functions (`RAISE EXCEPTION` in
 * supabase/migrations/004_*.sql). They are written for people, so they may be
 * shown as they are. Any other server or library text stays in the console:
 * it can be technical ("duplicate key value violates…") or meaningless ("down").
 */
export const USER_FACING_SERVER_MESSAGES: ReadonlySet<string> = new Set([
  'Enter a valid email address',
  'Household name must be 1-100 characters',
  'Invitation not found or already used',
  'Leave your current household before joining another',
  'Only the household owner can remove other members',
  'That person is already a member',
  'That person is not a member',
  'You already belong to a household',
  'You are not in a household',
]);

/** An error whose message the app wrote for the user and that may be shown as is. */
export class UserFacingError extends Error {
  override name = 'UserFacingError';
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
    const detail = this.safeDetail(error) ?? this.text(this.reason(error));
    return `${headline}. ${detail}`;
  }

  private text(key: keyof typeof FALLBACK): string {
    const translated = this.transloco.translate(`errors.${key}`);
    return translated && translated !== `errors.${key}` ? translated : FALLBACK[key];
  }

  /** A message that may be shown as is, or null. */
  private safeDetail(error: unknown): string | null {
    if (error instanceof UserFacingError) return error.message;
    const message = messageOf(error);
    return message && USER_FACING_SERVER_MESSAGES.has(message) ? message : null;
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
