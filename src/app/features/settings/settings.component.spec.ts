import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { signal } from '@angular/core';
import { SettingsComponent } from './settings.component';
import { LanguageService } from '../../core/services/language.service';
import { HouseholdService } from '../../core/services/household.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';
import { SyncService } from '../../core/services/sync.service';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('SettingsComponent', () => {
  let fixture: ComponentFixture<SettingsComponent>;
  let component: SettingsComponent;
  let langSpy: { currentLang: ReturnType<typeof signal>; availableLanguages: unknown[]; setLanguage: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    langSpy = {
      currentLang: signal('en'),
      availableLanguages: [{ code: 'en', label: 'English' }, { code: 'it', label: 'Italiano' }],
      setLanguage: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [
        SettingsComponent,
        MatIconTestingModule,
        translocoTesting(),
      ],
      providers: [
        { provide: LanguageService, useValue: langSpy },
        { provide: HouseholdService, useValue: { household: signal(null), members: signal([]), loading: signal(false), loadHousehold: vi.fn(), invitations: signal([]), loadError: signal(null) } },
        { provide: ErrorHandlerService, useValue: { handle: vi.fn() } },
        {
          provide: SyncService,
          useValue: {
            syncStatus: signal('idle'), isSyncing: signal(false), lastSyncTime: signal(null), failures: signal([]),
            lastCompleteSync: () => null, getSyncStats: () => ({ unsyncedCount: 0, lastSyncTime: null, tables: {} }), syncNow: vi.fn(),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('exposes the injected language service', () => {
    expect(component.lang).toBe(langSpy);
  });

  it('leaves the theme to the toolbar button', () => {
    expect(fixture.nativeElement.querySelector('mat-slide-toggle')).toBeNull();
  });

  it('renders an option for every available language once the select opens', () => {
    const trigger: HTMLElement = fixture.nativeElement.querySelector('mat-select');
    trigger.click();
    fixture.detectChanges();
    const options = document.body.querySelectorAll('mat-option');
    expect(options.length).toBe(langSpy.availableLanguages.length);
  });

  it('embeds the household settings panel', () => {
    expect(fixture.nativeElement.querySelector('pp-household-settings')).toBeTruthy();
  });
});
