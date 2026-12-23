import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { LoginComponent } from './login.component';
import { AuthService } from '../../../core/services/auth.service';
import { SnackbarService } from '../../../core/services/snackbar.service';
import { translocoTesting } from '../../../../testing/transloco-testing';

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let component: LoginComponent;
  let authSpy: {
    signIn: ReturnType<typeof vi.fn>;
    signInWithOAuth: ReturnType<typeof vi.fn>;
    takeLinkError: ReturnType<typeof vi.fn>;
  };
  let routerSpy: { navigateByUrl: ReturnType<typeof vi.fn> };
  let snackbar: { error: ReturnType<typeof vi.fn> };
  let query: Record<string, string>;

  beforeEach(async () => {
    authSpy = {
      signIn: vi.fn().mockResolvedValue({ success: true }),
      signInWithOAuth: vi.fn().mockResolvedValue(undefined),
      takeLinkError: vi.fn(() => null),
    };
    routerSpy = { navigateByUrl: vi.fn().mockResolvedValue(true) };
    snackbar = { error: vi.fn() };
    query = {};

    await TestBed.configureTestingModule({
      imports: [
        LoginComponent,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        { provide: AuthService, useValue: authSpy },
        { provide: Router, useValue: routerSpy },
        { provide: SnackbarService, useValue: snackbar },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { get queryParamMap() { return convertToParamMap(query); } } },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    // Template-driven forms (ngModel/ngForm) register their controls
    // asynchronously, so give validity a tick to settle before assertions.
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('starts with an empty, disabled form', () => {
    const submitButton = (fixture.nativeElement as HTMLElement).querySelector(
      'button[type="submit"]'
    ) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(true);
  });

  it('does not attempt to sign in when email or password is missing', async () => {
    component.email = '';
    component.password = '';

    await component.onSubmit();

    expect(authSpy.signIn).not.toHaveBeenCalled();
  });

  it('signs in and navigates home on success', async () => {
    component.email = 'user@example.com';
    component.password = 'secret123';

    await component.onSubmit();

    expect(authSpy.signIn).toHaveBeenCalledWith('user@example.com', 'secret123');
    expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/home');
  });

  it.each([
    ['/home/recipes', '/home/recipes'],
    ['/home/inventory?low=1', '/home/inventory?low=1'],
    ['https://evil.test/home', '/home'],
    ['//evil.test', '/home'],
    ['/auth/login', '/home'],
  ])('when asked to return to %s, continues to %s', async (returnUrl, target) => {
    query = { returnUrl };
    component.email = 'a@b.com';
    component.password = 'secret';
    await component.onSubmit();
    expect(routerSpy.navigateByUrl).toHaveBeenCalledWith(target);
  });

  it('says why a link did not sign the user in', () => {
    expect(snackbar.error).not.toHaveBeenCalled();
    authSpy.takeLinkError.mockReturnValue('linkExpired');
    TestBed.createComponent(LoginComponent).detectChanges();
    expect(snackbar.error).toHaveBeenCalledWith(expect.stringMatching(/link has expired/));
  });

  it('does not navigate when sign-in fails', async () => {
    authSpy.signIn.mockResolvedValue({ success: false, error: 'Invalid credentials' });
    component.email = 'user@example.com';
    component.password = 'wrong';

    await component.onSubmit();

    expect(routerSpy.navigateByUrl).not.toHaveBeenCalled();
  });

  it('resets the loading flag even when sign-in fails', async () => {
    authSpy.signIn.mockResolvedValue({ success: false, error: 'Invalid credentials' });
    component.email = 'user@example.com';
    component.password = 'wrong';

    await component.onSubmit();

    expect(component.loading()).toBe(false);
  });

  it('toggles password visibility', () => {
    expect(component.hidePassword()).toBe(true);
    component.togglePasswordVisibility();
    expect(component.hidePassword()).toBe(false);
  });

  it('delegates Google sign-in to AuthService', async () => {
    await component.signInWithGoogle();
    expect(authSpy.signInWithOAuth).toHaveBeenCalledWith('google');
  });

  it('delegates GitHub sign-in to AuthService', async () => {
    await component.signInWithGitHub();
    expect(authSpy.signInWithOAuth).toHaveBeenCalledWith('github');
  });
});
