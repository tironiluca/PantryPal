import { ApplicationInitStatus, Injectable, Injector, signal, computed, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Router } from '@angular/router';
import { createClient, SupabaseClient, User, Session, AuthError } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { SnackbarService } from './snackbar.service';
import { ErrorHandlerService } from './error-handler.service';
import { readAuthLink } from '../utils/auth-link';

export interface UserProfile {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  preferences?: any;
  createdAt?: string;
  lastSyncAt?: string;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private router = inject(Router);
  private snackbar = inject(SnackbarService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);
  private injector = inject(Injector);

  private supabase: SupabaseClient;
  private initialized = false;
  /** Read before the client is created, because the client clears the address. */
  private link = readAuthLink(window.location.href);
  /** The user who was already told that they are signed in. */
  private greetedUserId: string | null = null;

  // Reactive state using signals
  private currentUserSignal = signal<User | null>(null);
  private currentSessionSignal = signal<Session | null>(null);
  private loadingSignal = signal<boolean>(true);

  // Public computed signals
  currentUser = this.currentUserSignal.asReadonly();
  currentSession = this.currentSessionSignal.asReadonly();
  loading = this.loadingSignal.asReadonly();
  isAuthenticated = computed(() => this.currentUserSignal() !== null);

  constructor() {
    // Initialize Supabase client
    this.supabase = createClient(
      environment.supabase.url,
      environment.supabase.anonKey,
      {
        auth: {
          persistSession: true,
          storage: localStorage,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      }
    );

    // Initialize auth state
    this.initializeAuthState();
  }

  /**
   * Initialize authentication state from stored session
   */
  private async initializeAuthState(): Promise<void> {
    try {
      // Get current session
      const { data: { session }, error } = await this.supabase.auth.getSession();

      if (error) {
        throw error;
      }

      if (session) {
        this.currentSessionSignal.set(session);
        this.currentUserSignal.set(session.user);
        if (this.link.signsIn) {
          // The first time here with Google, GitHub or a confirmed email: there is no profile yet.
          void this.ensureUserProfile(session.user);
        } else {
          this.greetedUserId = session.user.id;
        }
      } else if (this.link.signsIn) {
        // It was used before, or has expired.
        this.link = { signsIn: false, error: 'signInNotCompleted' };
      }

      // Listen for auth state changes
      this.supabase.auth.onAuthStateChange((event, session) => {
        console.log('Auth state changed:', event);

        this.currentSessionSignal.set(session);
        this.currentUserSignal.set(session?.user ?? null);

        // Skip navigation during initial session restoration — let guards handle it
        if (!this.initialized) {
          return;
        }

        // Handle auth events only after initialization
        switch (event) {
          case 'SIGNED_IN':
            // Supabase also sends this every time the user comes back to the tab.
            if (!session || session.user.id === this.greetedUserId) break;
            this.greetedUserId = session.user.id;
            this.whenAppStarted(() => this.snackbar.success(this.transloco.translate('auth.signedIn')));
            // Navigation is handled by the calling component (LoginComponent, OAuth redirect)
            break;
          case 'PASSWORD_RECOVERY':
            // The page for the new password says enough.
            this.greetedUserId = session?.user.id ?? null;
            break;
          case 'SIGNED_OUT':
            this.greetedUserId = null;
            this.whenAppStarted(() => {
              this.snackbar.info(this.transloco.translate('auth.signedOut'));
              void this.router.navigate(['/auth/login']);
            });
            break;
          case 'TOKEN_REFRESHED':
            console.log('Token refreshed');
            break;
          case 'USER_UPDATED':
            this.whenAppStarted(() => this.snackbar.info(this.transloco.translate('auth.profileUpdated')));
            break;
        }
      });
    } catch (error) {
      this.whenAppStarted(() => this.errorHandler.handle(error, this.transloco.translate('auth.failedInit')));
    } finally {
      this.loadingSignal.set(false);
      this.initialized = true;
    }
  }

  /** Before the app has started there are no texts yet: a message would show its key, such as "auth.signedIn". */
  private whenAppStarted(action: () => void): void {
    // Not injected as a field: the app's initializer creates this service, so that would be circular.
    const init = this.injector.get(ApplicationInitStatus);
    if (init.done) action();
    else void init.donePromise.then(action);
  }

  /**
   * Sign up a new user with email and password
   */
  async signUp(email: string, password: string, displayName?: string): Promise<{ success: boolean; error?: string }> {
    try {
      const { data, error } = await this.supabase.auth.signUp({
        email,
        password,
        options: {
          // Project Pages lives under /PantryPal/ rather than the origin root.
          // Keep the existing default Site URL for root-hosted deployments.
          ...(new URL(document.baseURI).pathname !== '/'
            ? { emailRedirectTo: new URL('auth/login', document.baseURI).toString() }
            : {}),
          data: {
            display_name: displayName,
          },
        },
      });

      if (error) {
        throw error;
      }

      if (data.user) {
        // Create user profile in public.users table
        await this.createUserProfile(data.user, displayName);

        this.snackbar.success(this.transloco.translate('auth.accountCreatedCheckEmail'));
        return { success: true };
      }

      return { success: false, error: 'Failed to create account' };
    } catch (error) {
      const message = this.getAuthErrorMessage(error);
      this.snackbar.error(message);
      return { success: false, error: message };
    }
  }

  /**
   * Sign in with email and password
   */
  async signIn(email: string, password: string): Promise<{ success: boolean; error?: string }> {
    try {
      const { data, error } = await this.supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        throw error;
      }

      if (data.session && data.user) {
        // Ensure user profile exists (may be missing if created before profile table)
        await this.ensureUserProfile(data.user);
        return { success: true };
      }

      return { success: false, error: 'Failed to sign in' };
    } catch (error) {
      const message = this.getAuthErrorMessage(error);
      this.snackbar.error(message);
      return { success: false, error: message };
    }
  }

  /**
   * Sign in with OAuth provider (Google, GitHub, etc.)
   */
  async signInWithOAuth(provider: 'google' | 'github' | 'facebook'): Promise<void> {
    try {
      const { error } = await this.supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: new URL('home', document.baseURI).toString(),
        },
      });

      if (error) {
        throw error;
      }
    } catch (error) {
      const message = this.getAuthErrorMessage(error);
      this.snackbar.error(message);
    }
  }

  /**
   * Sign out the current user
   */
  async signOut(scope: 'global' | 'local' = 'global'): Promise<void> {
    try {
      const { error } = await this.supabase.auth.signOut({ scope });

      if (error) {
        throw error;
      }

      this.currentUserSignal.set(null);
      this.currentSessionSignal.set(null);
    } catch (error) {
      this.errorHandler.handle(error, this.transloco.translate('auth.failedSignOut'));
    }
  }

  /**
   * Send password reset email
   */
  async resetPassword(email: string): Promise<{ success: boolean; error?: string }> {
    try {
      const { error } = await this.supabase.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('auth/reset-password', document.baseURI).toString(),
      });

      if (error) {
        throw error;
      }

      this.snackbar.success(this.transloco.translate('auth.resetEmailSentShort'));
      return { success: true };
    } catch (error) {
      const message = this.getAuthErrorMessage(error);
      this.snackbar.error(message);
      return { success: false, error: message };
    }
  }

  /**
   * Update password (called from reset password page)
   */
  async updatePassword(newPassword: string): Promise<{ success: boolean; error?: string }> {
    try {
      const { error } = await this.supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        throw error;
      }

      this.snackbar.success(this.transloco.translate('auth.passwordUpdated'));
      return { success: true };
    } catch (error) {
      const message = this.getAuthErrorMessage(error);
      this.snackbar.error(message);
      return { success: false, error: message };
    }
  }

  /** The app was opened by a sign-in link, so the address holds its tokens or its error. */
  openedByLink(): boolean {
    return this.link.signsIn || this.link.error !== null;
  }

  /** Why that link did not sign anybody in: a key under `auth.errors`. Given once, to the page that tells the user. */
  takeLinkError(): string | null {
    const error = this.link.error;
    this.link = { signsIn: false, error: null };
    return error;
  }

  /**
   * Get current user ID
   */
  getCurrentUserId(): string | null {
    return this.currentUserSignal()?.id ?? null;
  }

  /**
   * Get current user email
   */
  getCurrentUserEmail(): string | null {
    return this.currentUserSignal()?.email ?? null;
  }

  /**
   * Get Supabase client (for direct use in other services)
   */
  getSupabaseClient(): SupabaseClient {
    return this.supabase;
  }

  /**
   * Ensure user profile exists in public.users table (creates if missing)
   */
  async ensureUserProfile(user = this.currentUserSignal()): Promise<void> {
    if (!user) return;
    try {
      const { data } = await this.supabase
        .from('users')
        .select('id')
        .eq('id', user.id)
        .maybeSingle();

      if (!data) {
        await this.createUserProfile(user);
      }
    } catch (error) {
      console.error('Failed to ensure user profile:', error);
    }
  }

  /**
   * Create user profile in public.users table
   */
  private async createUserProfile(user: User, displayName?: string): Promise<void> {
    // The name given at sign-up, or the one that Google or GitHub sends.
    const known = user.user_metadata;
    const name = displayName || known?.['display_name'] || known?.['full_name'] || known?.['name'];
    try {
      const { error } = await this.supabase
        .from('users')
        .insert({
          id: user.id,
          email: user.email!,
          display_name: name || user.email?.split('@')[0],
          preferences: {},
          created_at: new Date().toISOString(),
        });

      if (error) {
        // Ignore duplicate key errors (user already exists)
        if (!error.message.includes('duplicate') && !error.message.includes('unique')) {
          throw error;
        }
      }
    } catch (error) {
      console.error('Failed to create user profile:', error);
      // Don't throw - this is not critical for auth flow
    }
  }

  /**
   * Get user-friendly error message from auth error
   */
  private getAuthErrorMessage(error: any): string {
    if (typeof error === 'string') {
      return error;
    }

    const authError = error as AuthError;

    // Keep the raw failure visible for diagnosis; the snackbar only shows the mapped text.
    console.error('Supabase auth error', {
      name: authError?.name,
      status: authError?.status,
      code: (authError as { code?: string })?.code,
      message: authError?.message,
    });

    // The client could not reach Supabase at all, or the project is unavailable (for example paused).
    if (
      authError?.name === 'AuthRetryableFetchError' ||
      (typeof authError?.status === 'number' && authError.status >= 500)
    ) {
      return this.transloco.translate('auth.errors.unavailable');
    }

    // Common Supabase auth error messages
    switch (authError.message) {
      case 'Invalid login credentials':
        return this.transloco.translate('auth.errors.invalidCredentials');
      case 'Email not confirmed':
        return this.transloco.translate('auth.errors.emailNotConfirmed');
      case 'User already registered':
        return this.transloco.translate('auth.errors.alreadyRegistered');
      case 'Password should be at least 6 characters':
        return this.transloco.translate('auth.errors.passwordTooShort');
      default:
        return authError.message || this.transloco.translate('auth.errors.generic');
    }
  }
}
