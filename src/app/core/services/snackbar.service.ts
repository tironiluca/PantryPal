import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { MatSnackBar, MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';

/** On <html> while a toast is on screen, so FABs can move up instead of being covered (U3). */
export const TOAST_OPEN_CLASS = 'has-toast';

@Injectable({ providedIn: 'root' })
export class SnackbarService {
  private snackbar = inject(MatSnackBar);
  private document = inject(DOCUMENT);
  /** Material shows one toast at a time; a new one replaces the current one. */
  private current: MatSnackBarRef<TextOnlySnackBar> | null = null;

  success(message: string) {
    this.open(message, 3000, 'success-snackbar');
  }

  error(message: string) {
    this.open(message, 5000, 'error-snackbar');
  }

  info(message: string) {
    this.open(message, 3000);
  }

  warning(message: string) {
    this.open(message, 4000, 'warning-snackbar');
  }

  private open(message: string, duration: number, panelClass?: string) {
    const ref = this.snackbar.open(message, 'Close', {
      duration,
      ...(panelClass ? { panelClass } : {}),
      horizontalPosition: 'center',
      verticalPosition: 'bottom',
    });
    this.track(ref);
  }

  private track(ref: MatSnackBarRef<TextOnlySnackBar> | undefined) {
    if (!ref) return;
    const root = this.document.documentElement;
    this.current = ref;
    root.classList.add(TOAST_OPEN_CLASS);
    ref.afterDismissed().subscribe(() => {
      // Only the latest toast clears the flag; a replaced toast closing must not.
      if (this.current === ref) {
        this.current = null;
        root.classList.remove(TOAST_OPEN_CLASS);
      }
    });
  }
}
