import { TestBed } from '@angular/core/testing';
import { MatDatepickerIntl } from '@angular/material/datepicker';
import { TranslocoService } from '@jsverse/transloco';
import { translocoTesting } from '../../../testing/transloco-testing';
import { provideDatepickerIntl } from './transloco-datepicker-intl';

describe('TranslocoDatepickerIntl', () => {
  let intl: MatDatepickerIntl;
  let transloco: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideDatepickerIntl()],
    });
    transloco = TestBed.inject(TranslocoService);
    intl = TestBed.inject(MatDatepickerIntl);
  });

  it('is what provideDatepickerIntl provides', () => {
    expect(intl.constructor.name).toBe('TranslocoDatepickerIntl');
  });

  it('labels the toggle and the calendar in the active language, and redraws on a switch', () => {
    expect(intl.openCalendarLabel).toBe('Open calendar');
    const redraw = vi.fn();
    intl.changes.subscribe(redraw);

    transloco.setActiveLang('it');

    expect(intl.openCalendarLabel).toBe('Apri calendario');
    expect(intl.prevMonthLabel).toBe('Mese precedente');
    expect(intl.switchToMultiYearViewLabel).toBe('Scegli mese e anno');
    expect(redraw).toHaveBeenCalled();
  });

  it('reads a year range in the active language', () => {
    expect(intl.formatYearRangeLabel('2024', '2047')).toBe('2024 to 2047');
    transloco.setActiveLang('it');
    expect(intl.formatYearRangeLabel('2024', '2047')).toBe('da 2024 a 2047');
  });
});
