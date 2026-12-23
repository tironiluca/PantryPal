import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Router } from '@angular/router';
import { KeyboardService } from './keyboard.service';
import { SnackbarService } from './snackbar.service';

export interface ParsedCommand {
  action: string;
  target?: string;
  params?: Record<string, any>;
  confidence: number;
}

/** Sections in the order they are looked for. The shopping list is part of the meal plan. */
const SECTIONS: readonly { target: string; route: string; words: RegExp }[] = [
  { target: 'shopping-list', route: '/home/meal-plan/shopping-list', words: /\bshopping list\b/ },
  { target: 'inventory', route: '/home/inventory', words: /\b(?:inventory|pantry)\b/ },
  { target: 'recipes', route: '/home/recipes', words: /\brecipes?\b/ },
  { target: 'ingredients', route: '/home/ingredients', words: /\bingredients?\b/ },
  { target: 'meal-plan', route: '/home/meal-plan', words: /\bmeals?\b/ },
  { target: 'cart', route: '/home/cart', words: /\bcart\b/ },
  { target: 'settings', route: '/home/settings', words: /\bsettings?\b/ },
  { target: 'nutrition', route: '/home/nutrition', words: /\bnutrition\b/ },
  { target: 'home', route: '/home', words: /\bhome\b/ },
];

/** The first of these in a sentence is the command: "search for new potatoes" adds nothing. */
const VERBS: readonly { action: string; words: RegExp }[] = [
  { action: 'search', words: /\b(?:search(?: for)?|find|look(?:ing)? for)\b/ },
  { action: 'navigate', words: /\b(?:go to|navigate to|open|show)\b/ },
  { action: 'add', words: /\b(?:add|create|new)\b/ },
  { action: 'show', words: /\b(?:display|list)\b/ },
];

const HELP = /\bhelp\b|\bwhat can (?:you|i) (?:do|say)\b|\bcommands\b/;

/** "recipes for", in front of what to search for, and "in my recipes" or "recipes" behind it. */
const LIST_IN_FRONT = /^(?:(?:the|my|an?)\s+)?(recipes?|ingredients?|inventory|pantry)\b(?:\s+(?:for|with|called|named)\b)?\s*/;
const LIST_BEHIND = /(?:^|\s+)(?:(?:in|from|on)\s+(?:(?:the|my)\s+)?)?(recipes?|ingredients?|inventory|pantry)$/;

/**
 * Turns spoken English into actions. A list opens its form and applies a search itself, through the
 * same service as the keyboard shortcuts.
 */
@Injectable({
  providedIn: 'root',
})
export class VoiceCommandService {
  private router = inject(Router);
  private keyboard = inject(KeyboardService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);

  /** What to say. Each of these works as written. */
  readonly examples: readonly string[] = [
    'Go to inventory',
    'Open recipes',
    'Show meal plan',
    'Open the shopping list',
    'Navigate to settings',
    'Add ingredient',
    'Create recipe',
    'Add inventory item',
    'Search for milk',
    'Find recipe pasta',
    'Look for tomatoes',
    'List ingredients',
    'Show commands',
  ];

  /**
   * Parse a voice transcript into a structured command
   */
  parseCommand(transcript: string): ParsedCommand | null {
    const text = transcript.toLowerCase().replace(/[.,!?]+\s*$/, '').trim();

    let action = '';
    let start = Infinity;
    let end = 0;
    for (const verb of VERBS) {
      const match = verb.words.exec(text);
      if (match && match.index < start) {
        action = verb.action;
        start = match.index;
        end = start + match[0].length;
      }
    }

    if (action === 'search') return this.parseSearch(text.slice(end).trim());
    if (HELP.test(text)) return { action: 'help', confidence: 0.9 };
    if (action === 'add') return this.parseAdd(text);

    const section = action && SECTIONS.find(({ words }) => words.test(text));
    return section ? { action, target: section.target, confidence: action === 'show' ? 0.85 : 0.9 } : null;
  }

  /**
   * Execute a parsed command
   */
  async executeCommand(command: ParsedCommand): Promise<boolean> {
    try {
      switch (command.action) {
        case 'navigate':
        case 'show':
          return await this.goTo(command.target!, true);

        case 'add':
          return await this.executeAdd(command.target!);

        case 'search':
          return await this.executeSearch(command.target!, String(command.params?.['query'] ?? ''));

        case 'help':
          return true; // The overlay lists the examples.

        default:
          this.snackbar.warning(this.transloco.translate('voice.unknownCommand', { action: command.action }));
          return false;
      }
    } catch (error) {
      console.error('Failed to execute command:', error);
      this.snackbar.error(this.transloco.translate('voice.failedExecute'));
      return false;
    }
  }

  private parseAdd(text: string): ParsedCommand {
    const target = (['ingredient', 'recipe', 'inventory', 'item', 'meal'] as const).find(word => text.includes(word));
    switch (target) {
      case 'ingredient':
      case 'recipe':
        return { action: 'add', target, confidence: 0.85 };
      case 'meal':
        return { action: 'add', target: 'meal-plan', confidence: 0.8 };
      default:
        // Without a list ("add milk") it is most likely something for the pantry.
        return { action: 'add', target: 'inventory', confidence: target ? 0.85 : 0.5 };
    }
  }

  private parseSearch(text: string): ParsedCommand {
    const list = LIST_IN_FRONT.exec(text) ?? LIST_BEHIND.exec(text);
    const query = list ? text.replace(list[0], '').trim() : text;
    const section = list && SECTIONS.find(({ words }) => words.test(list[1]));
    return {
      action: 'search',
      target: section ? section.target : 'inventory',
      params: { query },
      confidence: query ? 0.8 : 0.3,
    };
  }

  private async goTo(target: string, announce: boolean): Promise<boolean> {
    const section = SECTIONS.find(s => s.target === target);
    if (!section) {
      this.snackbar.warning(this.transloco.translate('voice.unknownTarget', { target }));
      return false;
    }
    await this.router.navigate([section.route]);
    if (announce) this.snackbar.success(this.transloco.translate('voice.navigatedTo', { target: this.targetName(target) }));
    return true;
  }

  private async executeAdd(target: string): Promise<boolean> {
    // A meal needs a day first: the plan itself is the place to choose it.
    if (target === 'meal-plan') return this.goTo(target, true);

    const list = target === 'inventory' ? target : `${target}s`;
    if (!(await this.goTo(list, false))) return false;
    this.snackbar.info(this.transloco.translate('voice.openingAdd', { target: this.targetName(list) }));
    this.keyboard.requestAdd();
    return true;
  }

  private async executeSearch(target: string, query: string): Promise<boolean> {
    if (!query) {
      this.snackbar.warning(this.transloco.translate('voice.noSearchQuery'));
      return false;
    }
    if (!(await this.goTo(target, false))) return false;
    this.keyboard.requestSearch(query);
    this.snackbar.success(this.transloco.translate('voice.searchingFor', { query, target: this.targetName(target) }));
    return true;
  }

  /** The section's navigation label ("Meal Plan"), or the raw target if it has none. */
  private targetName(target: string): string {
    const name = target.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    const key = target === 'home' ? 'app.title' : target === 'shopping-list' ? 'shoppingList.title' : `home.${name}`;
    const label = this.transloco.translate(key);
    return label === key ? target.replace('-', ' ') : label;
  }
}
