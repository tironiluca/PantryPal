import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { RecipeImportService } from './recipe-import.service';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('RecipeImportService', () => {
  let service: RecipeImportService;
  let http: { get: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    http = { get: vi.fn() };
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        RecipeImportService,
        { provide: HttpClient, useValue: http },
      ],
    });
    service = TestBed.inject(RecipeImportService);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['https://example.com/recipe', true],
    ['http://localhost/recipe', false],
    ['https://127.0.0.1/recipe', false],
    ['https://192.168.1.10/recipe', false],
    ['http://[::1]/recipe', false],
    ['http://[fd00::1]/recipe', false],
    ['http://[::ffff:127.0.0.1]/recipe', false],
    ['http://100.64.0.1/recipe', false],
    ['http://printer.local/recipe', false],
    ['https://10.best-recipes.example/recipe', true],
    ['not-a-url', false],
  ])('validates %s as %s', (url, expected) => {
    expect(service.isValidUrl(url)).toBe(expected);
  });

  it('rejects private URLs without making an HTTP request, and says why', async () => {
    await expect(service.importFromUrl('http://localhost/private')).rejects.toThrow(
      'Recipe import does not support local or private network URLs'
    );
    expect(http.get).not.toHaveBeenCalled();
  });

  it('imports a Schema.org recipe from the first successful proxy', async () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Tomato Soup',
      recipeIngredient: ['2 tomatoes', '1 l water'],
      recipeInstructions: [{ '@type': 'HowToStep', text: 'Cook everything.' }],
      recipeYield: '4 servings',
      prepTime: 'PT15M',
      cookTime: 'PT30M',
    })}</script>`;
    http.get
      .mockReturnValueOnce(throwError(() => new Error('proxy unavailable')))
      .mockReturnValueOnce(of(html));

    const recipe = await service.importFromUrl('https://example.com/soup');

    expect(recipe.name).toBe('Tomato Soup');
    expect(recipe.ingredients).toEqual(['2 tomatoes', '1 l water']);
    expect(recipe.instructions).toBe('1. Cook everything.');
    expect(recipe.servings).toBe(4);
    expect(recipe.prepTime).toBe(15);
    expect(recipe.cookTime).toBe(30);
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it('numbers steps across HowToSection groups, plain strings and HowToStep objects', async () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Layer Cake',
      recipeIngredient: ['flour'],
      recipeInstructions: [
        { '@type': 'HowToSection', name: 'Cake', itemListElement: [
          { '@type': 'HowToStep', text: 'Mix the <b>batter</b>.' },
          { '@type': 'HowToStep', text: 'Bake.' },
        ] },
        { '@type': 'HowToSection', name: 'Frosting', itemListElement: [{ '@type': 'HowToStep', text: 'Whip cream.' }] },
        'Assemble.',
        { '@type': 'HowToStep' },
      ],
    })}</script>`;
    http.get.mockReturnValueOnce(of(html));

    const recipe = await service.importFromUrl('https://example.com/cake');

    expect(recipe.instructions).toBe('1. Mix the batter.\n\n2. Bake.\n\n3. Whip cream.\n\n4. Assemble.');
  });

  describe('first-party recipe fetcher', () => {
    const recipeHtml = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', recipeIngredient: ['water'] })}</script>`;
    let invoke: ReturnType<typeof vi.fn>;

    const signedIn = (result: unknown) => {
      invoke = vi.fn().mockResolvedValue(result);
      (service as any).auth = { isAuthenticated: () => true, getSupabaseClient: () => ({ functions: { invoke } }) };
    };

    it('uses the edge function and never contacts third-party proxies when it succeeds', async () => {
      signedIn({ data: { html: recipeHtml }, error: null });

      const recipe = await service.importFromUrl('https://example.com/soup');

      expect(invoke).toHaveBeenCalledWith('recipe-proxy', { body: { url: 'https://example.com/soup' } });
      expect(recipe.name).toBe('Soup');
      expect(http.get).not.toHaveBeenCalled();
    });

    it('falls back to the proxies when the function is not deployed', async () => {
      signedIn({ data: null, error: { context: new Response('{}', { status: 404 }) } });
      http.get.mockReturnValueOnce(of(recipeHtml));

      const recipe = await service.importFromUrl('https://example.com/soup');

      expect(recipe.name).toBe('Soup');
      expect(http.get).toHaveBeenCalledTimes(1);
    });

    it('falls back when the function call itself throws', async () => {
      signedIn(undefined);
      invoke.mockRejectedValue(new Error('network'));
      http.get.mockReturnValueOnce(of(recipeHtml));

      await expect(service.importFromUrl('https://example.com/soup')).resolves.toMatchObject({ name: 'Soup' });
    });

    it('does not send a URL the function refused to third-party proxies', async () => {
      signedIn({ data: null, error: { context: new Response(JSON.stringify({ error: 'Local network addresses are not supported' }), { status: 400 }) } });

      await expect(service.importFromUrl('https://intranet.example.com/a')).rejects.toThrow(
        'Failed to import recipe: Local network addresses are not supported'
      );
      expect(http.get).not.toHaveBeenCalled();
    });

    it('skips the function when signed out', async () => {
      invoke = vi.fn();
      (service as any).auth = { isAuthenticated: () => false, getSupabaseClient: () => ({ functions: { invoke } }) };
      http.get.mockReturnValueOnce(of(recipeHtml));

      await service.importFromUrl('https://example.com/soup');

      expect(invoke).not.toHaveBeenCalled();
    });
  });

  it('splits ingredient lines into an amount, a unit and a name', () => {
    expect(service.parseIngredientsWithQuantities(['400g tomatoes', 'salt to taste'])).toEqual([
      { original: '400g tomatoes', quantity: 400, unit: 'g', ingredientName: 'tomatoes' },
      { original: 'salt to taste', quantity: 0, unit: 'pcs', ingredientName: 'salt' },
    ]);
  });

  describe('what recipe sites publish', () => {
    const load = (html: string) => {
      http.get.mockReturnValueOnce(of(html));
      return service.importFromUrl('https://www.example.com/r');
    };
    const recipe = (fields: object) =>
      load(`<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', recipeIngredient: ['water'], ...fields })}</script>`);

    it('finds a recipe that has more than one type', async () => {
      await expect(recipe({ '@type': ['Recipe', 'NewsArticle'] })).resolves.toMatchObject({ name: 'Soup' });
    });

    it('finds a recipe inside a graph, next to other things', async () => {
      const graph = [null, { '@type': 'WebPage' }, { '@type': ['Recipe'], name: 'Pie', recipeIngredient: ['apples'] }];
      await expect(load(`<script type="application/ld+json">${JSON.stringify([{ '@graph': graph }])}</script>`)).resolves.toMatchObject({ name: 'Pie' });
    });

    it('finds the data when the page leaves out the quotes, and skips a broken block', async () => {
      await expect(
        load(`<script type=application/ld+json>{broken</script><script type=application/ld+json>{"@type":"Recipe","name":"Stew","recipeIngredient":["beef"]}</script>`)
      ).resolves.toMatchObject({ name: 'Stew', ingredients: ['beef'] });
    });

    it.each([
      ['PT1H30M', 90], ['PT45M', 45], ['P0DT30M', 30], ['P0Y0M0DT0H20M0.000S', 20], ['P1DT2H', 1560],
      ['PT1.5H', 90], ['PT90S', 2], ['about an hour', undefined], [45, undefined], [null, undefined],
    ])('reads a time of %s as %s minutes', async (cookTime, minutes) => {
      expect((await recipe({ cookTime })).cookTime).toBe(minutes);
    });

    // The server's column holds whole numbers: one row with 2.5 would stop all recipes from syncing.
    it.each([
      [4, 4], [2.5, 3], ['4 servings', 4], ['Serves 6-8', 6], [['12', '12 cookies'], 12], [0, undefined], ['a few', undefined],
    ])('reads servings of %s as %s', async (recipeYield, servings) => {
      expect((await recipe({ recipeYield })).servings).toBe(servings);
    });

    it.each([
      ['an empty list', []],
      ['steps without text', [{ '@type': 'HowToStep' }, null]],
      ['an empty text', ''],
      ['nothing', null],
    ])('says so when there are no instructions: %s', async (_case, recipeInstructions) => {
      expect((await recipe({ recipeInstructions })).instructions).toBe('No instructions available');
    });

    it.each([
      ['a step that only has a name', [{ '@type': 'HowToStep', name: 'Boil.' }], '1. Boil.'],
      ['one section instead of a list', { '@type': 'HowToSection', itemListElement: [{ text: 'Boil.' }, { text: 'Serve.' }] }, '1. Boil.\n\n2. Serve.'],
      ['one step in a section', [{ '@type': 'HowToSection', itemListElement: { text: 'Boil.' } }], '1. Boil.'],
      ['a text with markup', '<p>Boil.</p><p>Serve<br>hot.</p>', 'Boil.\n\nServe\nhot.'],
    ])('reads instructions from %s', async (_case, recipeInstructions, text) => {
      expect((await recipe({ recipeInstructions })).instructions).toBe(text);
    });

    it('decodes special characters everywhere', async () => {
      const result = await recipe({
        name: 'Grandma&#39;s cr&egrave;me &amp; cake',
        description: 'A <em>classic</em> &#8211; easy',
        recipeIngredient: ['&frac12; cup sugar', { text: 'salt&nbsp;' }, null],
        recipeInstructions: ['Heat to 180&deg;C, keep &lt;5 minutes'],
      });
      expect(result).toMatchObject({
        name: "Grandma's crème & cake",
        description: 'A classic – easy',
        ingredients: ['½ cup sugar', 'salt'],
        instructions: '1. Heat to 180°C, keep <5 minutes',
      });
    });

    it.each([
      ['https://x.example/a.jpg', 'https://x.example/a.jpg'],
      [[{ '@type': 'ImageObject', url: 'https://x.example/b.jpg' }], 'https://x.example/b.jpg'],
      [[], undefined],
      [{}, undefined],
    ])('reads the picture from %j', async (image, url) => {
      expect((await recipe({ image })).imageUrl).toBe(url);
    });

    it('reads a page marked up with microdata, from the recipe and not from the site around it', async () => {
      const result = await load(`
        <header itemscope itemtype="https://schema.org/WebSite"><span itemprop="name">My food blog</span></header>
        <article itemscope itemtype="https://schema.org/Recipe">
          <h1 itemprop="name">Apple <b>pie</b></h1>
          <li itemprop="recipeIngredient"><span>3</span> apples</li>
          <li itemprop="ingredients">200 g flour</li>
          <div itemprop="recipeInstructions"><p>Peel.</p><p>Bake.</p></div>
        </article>`);
      expect(result).toMatchObject({
        name: 'Apple pie',
        ingredients: ['3 apples', '200 g flour'],
        instructions: 'Peel.\n\nBake.',
        sourceName: 'example.com',
      });
    });

    it('says when a page has no recipe', async () => {
      await expect(load('<h1 itemprop="name">About us</h1>')).rejects.toThrow('Could not find recipe data on this page');
    });
  });

  it('gives one message when no proxy can load the page', async () => {
    http.get.mockReturnValue(throwError(() => new Error('down')));
    await expect(service.importFromUrl('https://example.com/r')).rejects.toThrow('Failed to import recipe. Make sure the URL is accessible');
    expect(http.get).toHaveBeenCalledTimes(3);
  });
});
