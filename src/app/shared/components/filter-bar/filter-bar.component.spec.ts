import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MatDialog } from '@angular/material/dialog';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { BehaviorSubject } from 'rxjs';
import { FilterBarComponent, FilterTemplateDirective } from './filter-bar.component';

@Component({
  standalone: true,
  imports: [FilterBarComponent, FilterTemplateDirective],
  template: `
    <pp-filter-bar [(query)]="query" [activeCount]="active" (cleared)="cleared = cleared + 1">
      @if (withFilters) {
        <ng-template ppFilters><span class="test-filter">Location</span></ng-template>
      }
    </pp-filter-bar>
  `,
})
class HostComponent {
  query = '';
  active = 0;
  cleared = 0;
  withFilters = true;
  bar = viewChild.required(FilterBarComponent);
}

describe('FilterBarComponent', () => {
  let wide: BehaviorSubject<{ matches: boolean; breakpoints: Record<string, boolean> }>;

  async function render(setup?: (host: HostComponent) => void) {
    await TestBed.configureTestingModule({
      imports: [
        HostComponent,
        MatIconTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { common: { search: 'Search', filters: 'Filters', done: 'Done' } } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [{ provide: BreakpointObserver, useValue: { observe: () => wide.asObservable() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    setup?.(fixture.componentInstance);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
  }

  beforeEach(() => {
    wide = new BehaviorSubject({ matches: false, breakpoints: {} });
  });

  it('binds the search field both ways', async () => {
    const { el, host, fixture } = await render();
    const input = el.querySelector<HTMLInputElement>('input[matInput]')!;
    input.value = 'milk';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.query).toBe('milk');
  });

  it('on narrow screens shows a Filters button with the active count, not the filters', async () => {
    const { el } = await render(host => (host.active = 2));
    const toggle = el.querySelector('.pp-filter-bar__toggle');
    expect(toggle?.textContent).toContain('Filters');
    expect(el.querySelector('.pp-filter-bar__count')?.textContent).toBe('2');
    expect(el.querySelector('.test-filter')).toBeNull();
  });

  it('opens the filters in a sheet', async () => {
    const { el, fixture } = await render();
    (el.querySelector('.pp-filter-bar__toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(TestBed.inject(MatDialog).openDialogs.length).toBe(1);
    expect(document.querySelector('.mat-mdc-dialog-container .test-filter')).not.toBeNull();
    TestBed.inject(MatDialog).closeAll();
  });

  it('shows the filters inline from 900 px, with no Filters button', async () => {
    wide.next({ matches: true, breakpoints: {} });
    const { el } = await render();
    expect(el.querySelector('.pp-filter-bar__inline .test-filter')).not.toBeNull();
    expect(el.querySelector('.pp-filter-bar__toggle')).toBeNull();
  });

  it('shows only the search field when there are no other filters', async () => {
    const { el } = await render(host => (host.withFilters = false));
    expect(el.querySelector('.pp-filter-bar__toggle')).toBeNull();
    expect(el.querySelector('.pp-filter-bar__inline')).toBeNull();
  });

  it('focuses the search field on request (keyboard shortcut)', async () => {
    const { el, host } = await render();
    host.bar().focusSearch();
    expect(document.activeElement).toBe(el.querySelector('input[matInput]'));
  });
});
