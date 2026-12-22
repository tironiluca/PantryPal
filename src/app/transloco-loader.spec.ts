import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { TranslocoHttpLoader } from './transloco-loader';

describe('TranslocoHttpLoader', () => {
  it.each(['/', '/PantryPal/'])('loads translations relative to %s', (path) => {
    const base = document.createElement('base');
    base.href = `https://example.test${path}`;
    document.head.prepend(base);
    try {
      const get = vi.fn(() => of({}));
      TestBed.configureTestingModule({
        providers: [{ provide: HttpClient, useValue: { get } }],
      });

      TestBed.inject(TranslocoHttpLoader).getTranslation('it');

      expect(get).toHaveBeenCalledWith(`https://example.test${path}assets/i18n/it.json`);
    } finally {
      base.remove();
    }
  });
});
