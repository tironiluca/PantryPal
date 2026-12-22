import { parseReceiptText, validReceiptItem } from './receipt-parser';

describe('receipt parser', () => {
  it('reads Italian and English prices but never imports them as quantities', () => {
    expect(parseReceiptText([
      'SUPERMARKET',
      'LATTE UHT 1L 1,29 A',
      '2 x EGGS 4.50',
      '0,450 kg BANANE € 1,35',
      'PANE 1,25 EUR',
      'TOTAL 8.39',
      'CARTA 8,39',
      'IVA 0,35',
      'SCONTO LATTE -0,20',
      '22/12/2026 10.30',
    ].join('\n'))).toEqual([
      { name: 'LATTE UHT 1L', quantity: 1, unit: 'pcs', source: 'LATTE UHT 1L 1,29 A' },
      { name: 'EGGS', quantity: 2, unit: 'pcs', source: '2 x EGGS 4.50' },
      { name: 'BANANE', quantity: 0.45, unit: 'kg', source: '0,450 kg BANANE € 1,35' },
      { name: 'PANE', quantity: 1, unit: 'pcs', source: 'PANE 1,25 EUR' },
    ]);
  });

  it('recognises counts and weights before an explicit unit price', () => {
    expect(parseReceiptText('YOGURT 3 x 0,79 2,37\nMELE 0,750 kg x 2,00 1,50'))
      .toMatchObject([
        { name: 'YOGURT', quantity: 3, unit: 'pcs' },
        { name: 'MELE', quantity: 0.75, unit: 'kg' },
      ]);
  });

  it('skips totals, refunds, dates and standalone price or quantity lines', () => {
    expect(parseReceiptText('TOTALE DA PAGARE 14,50\nREFUND 1.20\nVISA 14.50\n2 x 1,30\n1,30\n0,00 kg RISO 0,00\n')).toEqual([]);
  });

  it('requires a valid name, finite positive quantity and supported unit', () => {
    expect(validReceiptItem({ name: ' ', quantity: 1, unit: 'pcs', source: '' })).toBe(false);
    expect(validReceiptItem({ name: 'Rice', quantity: Infinity, unit: 'kg', source: '' })).toBe(false);
    expect(validReceiptItem({ name: 'Rice', quantity: 0, unit: 'kg', source: '' })).toBe(false);
    expect(validReceiptItem({ name: 'Rice', quantity: 0.5, unit: 'kg', source: '' })).toBe(true);
  });
});
