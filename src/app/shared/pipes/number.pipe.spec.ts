import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { translocoTesting } from '../../../testing/transloco-testing';
import { DateTimePipe, NumberPipe, QuantityPipe } from './number.pipe';

@Component({
  standalone: true,
  imports: [NumberPipe, QuantityPipe, DateTimePipe, TranslocoModule],
  // Inside *transloco, like every template in the app: it re-renders on a language switch.
  template: `<ng-container *transloco="let t"
    ><i>{{ value() | ppNumber }}</i
    ><i>{{ value() | ppNumber: 1 }}</i
    ><i>{{ value() | ppQuantity: 'pcs' }}</i
    ><i>{{ when() | ppDateTime }}</i></ng-container>`,
})
class Host {
  value = signal<number | null>(12345.67);
  when = signal<string | null>(new Date(2026, 11, 5, 14, 30).toISOString());
}

describe('number pipes', () => {
  let transloco: TranslocoService;

  beforeEach(() => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
    TestBed.configureTestingModule({ imports: [Host, translocoTesting()] });
    transloco = TestBed.inject(TranslocoService);
  });

  afterEach(() => vi.restoreAllMocks());

  // Intl puts a narrow no-break space before AM/PM.
  const texts = (el: HTMLElement) => [...el.querySelectorAll('i')].map(i => i.textContent!.replace(/\s/g, ' '));

  it('write numbers, quantities and timestamps in the active language, and follow a switch', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(texts(fixture.nativeElement)).toEqual(['12,346', '12,345.7', '12345.67 pcs', 'Dec 5, 2026, 2:30 PM']);

    transloco.setActiveLang('it');
    fixture.detectChanges();
    expect(texts(fixture.nativeElement)).toEqual(['12.346', '12.345,7', '12345,67 pz', '5 dic 2026, 14:30']);
  });

  it('show nothing for a missing value or an invalid date', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.value.set(null);
    fixture.componentInstance.when.set(null);
    fixture.detectChanges();
    expect(texts(fixture.nativeElement)).toEqual(['', '', '', '']);

    fixture.componentInstance.when.set('not a date');
    fixture.detectChanges();
    expect(texts(fixture.nativeElement)[3]).toBe('');
  });
});
