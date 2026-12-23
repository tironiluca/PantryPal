import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { VoiceCommandService, ParsedCommand } from './voice-command.service';
import { KeyboardService } from './keyboard.service';
import { SnackbarService } from './snackbar.service';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('VoiceCommandService', () => {
  let service: VoiceCommandService;
  let router: { navigate: ReturnType<typeof vi.fn> };
  let snackbar: {
    success: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    router = { navigate: vi.fn(async () => true) };
    snackbar = {
      success: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        VoiceCommandService,
        { provide: Router, useValue: router },
        { provide: SnackbarService, useValue: snackbar },
      ],
    });
    service = TestBed.inject(VoiceCommandService);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['go to recipes', { action: 'navigate', target: 'recipes', confidence: 0.9 }],
    ['open meal plan', { action: 'navigate', target: 'meal-plan', confidence: 0.9 }],
    ['add ingredient', { action: 'add', target: 'ingredient', confidence: 0.85 }],
    ['create recipe', { action: 'add', target: 'recipe', confidence: 0.85 }],
    [
      'search for milk',
      { action: 'search', target: 'inventory', params: { query: 'milk' }, confidence: 0.8 },
    ],
    [
      'find recipe pasta',
      { action: 'search', target: 'recipes', params: { query: 'pasta' }, confidence: 0.8 },
    ],
    ['display ingredients', { action: 'show', target: 'ingredients', confidence: 0.85 }],
    ['help', { action: 'help', confidence: 0.9 }],
  ])('parses %s', (transcript, expected) => {
    expect(service.parseCommand(transcript)).toEqual(expected);
  });

  it.each([
    ['open recipe', 'navigate', 'recipes'],
    ['Show me the ingredients.', 'navigate', 'ingredients'],
    ['open the shopping list', 'navigate', 'shopping-list'],
    ['add milk to the inventory', 'add', 'inventory'],
    ['add a meal', 'add', 'meal-plan'],
    ['new recipe', 'add', 'recipe'],
    ['show commands', 'help', undefined],
    ['what can you do', 'help', undefined],
  ])('understands "%s"', (transcript, action, target) => {
    const command = service.parseCommand(transcript);
    expect([command?.action, command?.target]).toEqual([action, target]);
  });

  it.each([
    ['search milk', 'inventory', 'milk'],
    ['Search for olive oil.', 'inventory', 'olive oil'],
    // "new" and "open" are commands too, but not here.
    ['search for new potatoes', 'inventory', 'new potatoes'],
    ['look for tomatoes in my inventory', 'inventory', 'tomatoes'],
    ['search recipes for pasta', 'recipes', 'pasta'],
    ['find pasta recipes', 'recipes', 'pasta'],
    ['find ingredient salt', 'ingredients', 'salt'],
    ['search for recipes', 'recipes', ''],
  ])('hears what to search for in "%s"', (transcript, target, query) => {
    expect(service.parseCommand(transcript)).toMatchObject({ action: 'search', target, params: { query } });
  });

  it.each(['tell me a joke', 'open the door', 'the address is wrong', 'show off', ''])('does not act on "%s"', transcript => {
    expect(service.parseCommand(transcript)).toBeNull();
  });

  it.each([
    ['add ingredient', '/home/ingredients', 'Ingredients'],
    ['add recipe', '/home/recipes', 'Recipes'],
    ['add inventory item', '/home/inventory', 'Inventory'],
  ])('"%s" goes to the list and opens its form', async (transcript, route, name) => {
    const add = vi.fn();
    TestBed.inject(KeyboardService).addNew$.subscribe(add);
    // The list can only hear this once it is there.
    router.navigate.mockImplementation(async () => {
      expect(add).not.toHaveBeenCalled();
      return true;
    });

    await expect(service.executeCommand(service.parseCommand(transcript)!)).resolves.toBe(true);

    expect(router.navigate).toHaveBeenCalledWith([route]);
    expect(add).toHaveBeenCalledTimes(1);
    expect(snackbar.warning).not.toHaveBeenCalled();
    expect(snackbar.info).toHaveBeenCalledWith(`Opening add ${name} dialog...`);
  });

  it('only opens the meal plan for "add meal", where a day has to be chosen first', async () => {
    const add = vi.fn();
    TestBed.inject(KeyboardService).addNew$.subscribe(add);
    await expect(service.executeCommand(service.parseCommand('add meal')!)).resolves.toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(['/home/meal-plan']);
    expect(snackbar.success).toHaveBeenCalledWith('Navigated to Meal Plan');
    expect(add).not.toHaveBeenCalled();
  });

  it('hands the search text to the list', async () => {
    const search = vi.fn();
    TestBed.inject(KeyboardService).search$.subscribe(search);
    await expect(service.executeCommand(service.parseCommand('search recipes for pasta')!)).resolves.toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(['/home/recipes']);
    expect(search).toHaveBeenCalledExactlyOnceWith('pasta');
  });

  it('understands every example it gives, and can do it', async () => {
    for (const example of service.examples) {
      const command = service.parseCommand(example);
      expect(command?.confidence, example).toBeGreaterThan(0.5);
      await expect(service.executeCommand(command!), example).resolves.toBe(true);
    }
    expect(snackbar.warning).not.toHaveBeenCalled();
  });

  it('reports a section it does not know', async () => {
    await expect(service.executeCommand({ action: 'navigate', target: 'garage', confidence: 1 })).resolves.toBe(false);
    expect(snackbar.warning).toHaveBeenCalledWith('Unknown navigation target: garage');
  });

  it('executes navigation and reports success', async () => {
    const command: ParsedCommand = { action: 'navigate', target: 'inventory', confidence: 0.9 };

    await expect(service.executeCommand(command)).resolves.toBe(true);

    expect(router.navigate).toHaveBeenCalledWith(['/home/inventory']);
    expect(snackbar.success).toHaveBeenCalledWith('Navigated to Inventory');
  });

  it('executes search after navigation and rejects an empty query', async () => {
    await expect(
      service.executeCommand({
        action: 'search',
        target: 'recipes',
        params: { query: 'pasta' },
        confidence: 0.8,
      })
    ).resolves.toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(['/home/recipes']);
    expect(snackbar.success).toHaveBeenCalledWith('Searching for "pasta" in Recipes');

    await expect(
      service.executeCommand({
        action: 'search',
        target: 'recipes',
        params: {},
        confidence: 0.3,
      })
    ).resolves.toBe(false);
    expect(snackbar.warning).toHaveBeenCalledWith('No search query provided');
  });

  it('reports unknown commands and catches execution errors', async () => {
    await expect(service.executeCommand({ action: 'unknown', confidence: 0 })).resolves.toBe(false);
    expect(snackbar.warning).toHaveBeenCalledWith('Unknown command: unknown');

    router.navigate.mockRejectedValueOnce(new Error('navigation failed'));
    await expect(
      service.executeCommand({
        action: 'navigate',
        target: 'home',
        confidence: 0.9,
      })
    ).resolves.toBe(false);
    expect(snackbar.error).toHaveBeenCalledWith('Failed to execute voice command');
  });
});
