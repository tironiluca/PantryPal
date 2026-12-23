import { Unit } from '../services/unit-converter.service';

/** One line of a recipe's ingredient list. `quantity` is 0 when the line gives none, as in "salt to taste". */
export interface IngredientLine {
  quantity: number;
  unit: Unit;
  ingredient: string;
}

/** What recipe sites write, in English and Italian, and the app's unit with how many of it one is. */
const UNIT_WORDS: Record<string, [Unit, number]> = {
  ...words('g', 1, 'g gr gram grams grammo grammi'),
  ...words('g', 100, 'hg etto etti'),
  ...words('kg', 1, 'kg kgs kilo kilos kilogram kilograms chilo chili chilogrammo chilogrammi'),
  ...words('oz', 1, 'oz ounce ounces oncia once'),
  ...words('lb', 1, 'lb lbs pound pounds libbra libbre'),
  ...words('ml', 1, 'ml milliliter milliliters millilitre millilitres millilitro millilitri'),
  ...words('ml', 10, 'cl centiliter centiliters centilitre centilitres centilitro centilitri'),
  ...words('ml', 100, 'dl deciliter deciliters decilitre decilitres decilitro decilitri'),
  ...words('l', 1, 'l lt liter liters litre litres litro litri'),
  ...words('cup', 1, 'cup cups tazza tazze'),
  ...words('tbsp', 1, 'tbsp tbsps tbs tablespoon tablespoons cucchiaio cucchiai'),
  ...words('tsp', 1, 'tsp tsps teaspoon teaspoons cucchiaino cucchiaini'),
  ...words('pcs', 1, 'pc pcs piece pieces pz pezzo pezzi'),
};

const PIECES: [Unit, number] = ['pcs', 1];

const FRACTIONS: Record<string, string> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

// "1 1/2", "1/2", "1.5", "1,5", "1,000"
const NUMBER = String.raw`\d+\s+\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)*`;
// The second number of "2-3" or "2 to 3" is dropped: the recipe works with the first.
const AMOUNT = String.raw`(${NUMBER})(?:\s*(?:[-–—]|to|or|a|o)\s*(?:${NUMBER}))?`;
const LEADING = new RegExp(String.raw`^${AMOUNT}(\s*)(.*)$`, 'iu');
const TRAILING = new RegExp(String.raw`^(.*\p{L}.*?)[\s:,]+${AMOUNT}\s*(\p{L}*)\.?$`, 'iu');
const UNSPECIFIED =
  /[\s,(]*(?:\bto taste\b|\bas needed\b|\bq\.?\s?b\.?|\bquanto basta\b|\ba piacere\b)\s*\)?\s*$/iu;

/**
 * Reads "2 cups flour", "400g pasta", "1½ tsp salt", "3 eggs", "200 g di farina" and "Spaghetti 320 g".
 * Words that are not a unit of the app stay in the name, so "2 cloves garlic" is 2 pieces.
 */
export function parseIngredientLine(line: string): IngredientLine {
  const text = line
    .slice(0, 500) // Whatever a page holds that is longer than this is not an ingredient.
    .replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, fraction => ` ${FRACTIONS[fraction]}`)
    .replace(/⁄/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

  // "2 x 400 g tins of tomatoes"
  const times = /^(\d+)\s*[x×]\s*(?=\d)(.+)$/iu.exec(text);
  if (times) {
    const each = parseIngredientLine(times[2]);
    if (each.quantity > 0) return { ...each, quantity: each.quantity * Number(times[1]) };
  }

  const leading = LEADING.exec(text);
  if (leading && toNumber(leading[1]) > 0) {
    const [, number, space, rest] = leading;
    const word = /^(\p{L}+)\.?(?![\p{L}'’-])\s*(.*)$/u.exec(rest);
    const unit = word && UNIT_WORDS[word[1].toLowerCase()];
    const name = cleanName(unit ? word[2] : rest);
    // Without a unit there must be a space: "7up" is a name.
    if (name && (unit || space)) return toLine(number, unit || PIECES, name);
  }

  const trailing = TRAILING.exec(text);
  if (trailing) {
    const [, name, number, word] = trailing;
    const unit = word ? UNIT_WORDS[word.toLowerCase()] : PIECES;
    if (unit && toNumber(number) > 0) return toLine(number, unit, cleanName(name));
  }

  // "A cup of milk", "un litro di latte", "un'arancia"
  const one = /^(?:an?|one|un[oa]?)\s+(.+)$/iu.exec(text) ?? /^un['’](.+)$/iu.exec(text);
  if (one && !UNSPECIFIED.test(text)) return parseIngredientLine(`1 ${one[1]}`);

  return { quantity: 0, unit: 'pcs', ingredient: cleanName(text) || text };
}

function toLine(
  number: string,
  [unit, factor]: [Unit, number],
  ingredient: string
): IngredientLine {
  return { quantity: Math.round(toNumber(number) * factor * 1000) / 1000, unit, ingredient };
}

/** Without "(240 ml)" in front, "of" or "di", and "to taste" at the end. */
function cleanName(name: string): string {
  return name
    .replace(/^\([^)]*\)\s*/, '')
    .replace(/^(?:of|di|del|della|dello|dei|degli|delle)\s+|^(?:d|dell)['’]\s*/iu, '')
    .replace(UNSPECIFIED, '')
    .trim();
}

function toNumber(text: string): number {
  return text.split(' ').reduce((sum, part) => {
    if (part.includes('/')) {
      const [top, bottom] = part.split('/').map(Number);
      return sum + (bottom ? top / bottom : 0);
    }
    // "1,000" and "1.000,5" group thousands; "1,5" and "0,250" are Italian decimals.
    const plain = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(part)
      ? part.replace(/,/g, '')
      : /^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(part)
        ? part.replace(/\./g, '').replace(',', '.')
        : part.replace(',', '.');
    return sum + (Number(plain) || 0);
  }, 0);
}

function words(unit: Unit, factor: number, list: string): Record<string, [Unit, number]> {
  return Object.fromEntries(list.split(' ').map(word => [word, [unit, factor] as [Unit, number]]));
}
