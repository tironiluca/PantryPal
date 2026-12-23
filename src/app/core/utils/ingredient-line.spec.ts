import { parseIngredientLine } from './ingredient-line';

describe('parseIngredientLine', () => {
  it.each([
    // English
    ['2 cups flour', 2, 'cup', 'flour'],
    ['400g pasta', 400, 'g', 'pasta'],
    ['1/2 cup milk', 0.5, 'cup', 'milk'],
    ['1 1/2 cups sugar', 1.5, 'cup', 'sugar'],
    ['1½ tsp salt', 1.5, 'tsp', 'salt'],
    ['¼ teaspoon pepper', 0.25, 'tsp', 'pepper'],
    ['2-3 tbsp olive oil', 2, 'tbsp', 'olive oil'],
    ['2 to 3 tablespoons olive oil', 2, 'tbsp', 'olive oil'],
    ['1 lb. ground beef', 1, 'lb', 'ground beef'],
    ['1,000 g potatoes', 1000, 'g', 'potatoes'],
    ['1 cup (240 ml) of milk', 1, 'cup', 'milk'],
    ['2 x 400 g tins of tomatoes', 800, 'g', 'tins of tomatoes'],
    ['3 eggs', 3, 'pcs', 'eggs'],
    ['2 large eggs', 2, 'pcs', 'large eggs'],
    ['2 cloves garlic', 2, 'pcs', 'cloves garlic'],
    ['1 (14 oz) can chickpeas', 1, 'pcs', 'can chickpeas'],
    ['2 green apples', 2, 'pcs', 'green apples'],
    ['An onion, chopped', 1, 'pcs', 'onion, chopped'],
    ['A cup of milk', 1, 'cup', 'milk'],
    ['A pinch of salt', 1, 'pcs', 'pinch of salt'],
    // Italian
    ['200 g di farina', 200, 'g', 'farina'],
    ["500 ml d'acqua", 500, 'ml', 'acqua'],
    ['1,5 kg di patate', 1.5, 'kg', 'patate'],
    ['2 cucchiai di olio', 2, 'tbsp', 'olio'],
    ['1 cucchiaino di sale', 1, 'tsp', 'sale'],
    ['2 dl di latte', 200, 'ml', 'latte'],
    ['Un etto di prosciutto', 100, 'g', 'prosciutto'],
    ['Un litro di latte', 1, 'l', 'latte'],
    ["Un cucchiaio d'olio", 1, 'tbsp', 'olio'],
    ['0,250 l di panna', 0.25, 'l', 'panna'],
    ['1.000,5 g di zucca', 1000.5, 'g', 'zucca'],
    ['2 etti di prosciutto', 200, 'g', 'prosciutto'],
    ["Un'arancia", 1, 'pcs', 'arancia'],
    ['Spaghetti 320 g', 320, 'g', 'Spaghetti'],
    ['Farina 00 250 g', 250, 'g', 'Farina 00'],
    ['Tuorli (di uova medie) 6', 6, 'pcs', 'Tuorli (di uova medie)'],
    ['Pecorino romano 1,5 hg', 150, 'g', 'Pecorino romano'],
  ])('reads "%s"', (line, quantity, unit, ingredient) => {
    expect(parseIngredientLine(line)).toEqual({ quantity, unit, ingredient });
  });

  it.each([
    ['Salt to taste', 'Salt'],
    ['Salt and pepper, to taste', 'Salt and pepper'],
    ['Sale q.b.', 'Sale'],
    ['Pepe nero q.b', 'Pepe nero'],
    ['Olio (quanto basta)', 'Olio'],
    ['Fresh basil', 'Fresh basil'],
    ['7up', '7up'],
    ['00 flour', '00 flour'],
    ['Vitamin B12', 'Vitamin B12'],
    ['200 g', '200 g'],
    ['', ''],
  ])('invents no amount for "%s"', (line, ingredient) => {
    expect(parseIngredientLine(line)).toEqual({ quantity: 0, unit: 'pcs', ingredient });
  });
});
