import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { isIpLiteral, isPrivateAddress } from '../../../../supabase/functions/recipe-proxy/validate';
import { parseIngredientLine } from '../utils/ingredient-line';
import { AuthService } from './auth.service';
import { UserFacingError } from './error-handler.service';
import { TranslocoService } from '@jsverse/transloco';

export interface ImportedRecipe {
  name: string;
  ingredients: string[];
  instructions: string;
  prepTime?: number; // minutes
  cookTime?: number; // minutes
  totalTime?: number; // minutes
  servings?: number;
  description?: string;
  imageUrl?: string;
  sourceUrl: string;
  sourceName?: string;
}

export interface ParsedIngredient {
  original: string;
  quantity: number;
  unit: string;
  ingredientName: string;
}

/** The first-party fetcher refused the URL (e.g. a private address); do not retry elsewhere. */
export class RecipeUrlRejectedError extends Error {}

@Injectable({
  providedIn: 'root',
})
export class RecipeImportService {
  private http = inject(HttpClient);
  private auth = inject(AuthService, { optional: true });
  private transloco = inject(TranslocoService);

  /**
   * Import recipe from URL
   * Note: This requires a CORS proxy or backend endpoint to fetch the HTML
   */
  async importFromUrl(url: string): Promise<ImportedRecipe> {
    try {
      // Try multiple CORS proxies with timeout
      const html = await this.fetchWithFallback(url);

      const recipe = this.parseRecipeFromHtml(html, url);

      if (!recipe) {
        throw new UserFacingError('Could not find recipe data on this page', 'recipes.importNoRecipe');
      }

      return recipe;
    } catch (error) {
      console.error('Failed to import recipe:', error);
      if (error instanceof UserFacingError) throw error;
      if (error instanceof RecipeUrlRejectedError) {
        throw new UserFacingError(`Failed to import recipe: ${error.message}`, 'recipes.importRejected');
      }
      throw new UserFacingError(
        'Failed to import recipe. Make sure the URL is accessible and contains a valid recipe.',
        'recipes.importFailed'
      );
    }
  }

  /** Schema.org data in a script (what most sites publish), or marked up in the page itself. */
  private parseRecipeFromHtml(html: string, sourceUrl: string): ImportedRecipe | null {
    // A parsed document that is never shown: its scripts do not run and nothing is loaded.
    const page = new DOMParser().parseFromString(html, 'text/html');
    return this.parseJsonLd(page, sourceUrl) ?? this.parseMicrodata(page, sourceUrl);
  }

  private parseJsonLd(page: Document, sourceUrl: string): ImportedRecipe | null {
    for (const script of Array.from(page.querySelectorAll('script[type="application/ld+json"]'))) {
      try {
        const json = JSON.parse(script.textContent ?? '');
        const nodes = [json].flat().flatMap(item => [item, item?.['@graph']].flat());
        // The type can be a list: ["Recipe", "NewsArticle"]
        const recipe = nodes.find(node => [node?.['@type']].flat().includes('Recipe'));
        if (recipe) return this.extractRecipeFromSchemaOrg(recipe, sourceUrl);
      } catch {
        // Invalid JSON in this script: the page may have another one.
      }
    }
    return null;
  }

  private extractRecipeFromSchemaOrg(data: any, sourceUrl: string): ImportedRecipe {
    return {
      name: this.plainText(data.name) || 'Untitled Recipe',
      ingredients: [data.recipeIngredient ?? []].flat()
        .map(line => this.plainText(line?.text ?? line))
        .filter(line => line.length > 0),
      instructions: this.parseInstructions(data.recipeInstructions),
      prepTime: this.parseDuration(data.prepTime),
      cookTime: this.parseDuration(data.cookTime),
      totalTime: this.parseDuration(data.totalTime),
      servings: this.parseServings(data.recipeYield),
      description: this.plainText(data.description) || undefined,
      imageUrl: this.extractImageUrl(data.image),
      sourceUrl,
      sourceName: this.extractDomain(sourceUrl),
    };
  }

  /** `itemprop` attributes. Read inside the recipe: the site and its author have a name as well. */
  private parseMicrodata(page: Document, sourceUrl: string): ImportedRecipe | null {
    const scope = page.querySelector('[itemtype*="schema.org/Recipe"]') ?? page;
    const texts = (...props: string[]) =>
      Array.from(scope.querySelectorAll(props.map(prop => `[itemprop="${prop}"]`).join()), element => this.plainText(element.innerHTML))
        .filter(text => text.length > 0);

    const ingredients = texts('recipeIngredient', 'ingredients');
    if (ingredients.length === 0) return null; // Not a valid recipe

    return {
      name: texts('name')[0] ?? 'Untitled Recipe',
      ingredients: ingredients.map(line => line.replace(/\s+/g, ' ')),
      instructions: texts('recipeInstructions').join('\n\n') || this.transloco.translate('recipes.noInstructions'),
      sourceUrl,
      sourceName: this.extractDomain(sourceUrl),
    };
  }

  /** A text, or steps: strings, HowToStep objects, or HowToSection groups of steps. */
  private parseInstructions(instructions: any): string {
    let text = '';
    if (typeof instructions === 'string') {
      text = this.plainText(instructions);
    } else if (instructions) {
      const flatten = (items: any): any[] =>
        [items].flat().flatMap(item => (item?.itemListElement ? flatten(item.itemListElement) : [item]));
      const steps = flatten(instructions)
        .map(step => this.plainText(step?.text ?? step?.name ?? step))
        .filter(step => step.length > 0);
      text = Array.isArray(instructions) || steps.length > 1 ? steps.map((step, i) => `${i + 1}. ${step}`).join('\n\n') : steps.join();
    }
    return text || this.transloco.translate('recipes.noInstructions');
  }

  /** Minutes in an ISO 8601 duration: PT1H30M, P0DT30M, PT90S. */
  private parseDuration(duration: unknown): number | undefined {
    const match = typeof duration === 'string'
      && /^P(?:[\d.]+Y)?(?:[\d.]+M)?(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/i.exec(duration.trim());
    if (!match) return undefined;
    const [days, hours, minutes, seconds] = match.slice(1).map(part => Number(part) || 0);
    return Math.round((days * 24 + hours) * 60 + minutes + seconds / 60);
  }

  /** 4, "4 servings" or ["4", "4 servings"]. Always whole: the server's column takes nothing else. */
  private parseServings(value: unknown): number | undefined {
    const [first] = [value].flat();
    const servings = typeof first === 'number' ? Math.round(first) : parseInt(/\d+/.exec(String(first ?? ''))?.[0] ?? '', 10);
    return servings > 0 ? servings : undefined;
  }

  /** A link, an ImageObject, or a list of either. */
  private extractImageUrl(image: any): string | undefined {
    const [first] = [image].flat();
    const url = first?.url ?? first;
    return typeof url === 'string' && url ? url : undefined;
  }

  /** The text of some HTML, with its line breaks and with `&#39;` and the like decoded. Empty for anything else. */
  private plainText(html: unknown): string {
    if (typeof html !== 'string') return '';
    const withBreaks = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n');
    const text = new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? '';
    return text.replace(/\u00a0/g, ' ').trim();
  }

  /**
   * Extract domain name from URL
   */
  private extractDomain(url: string): string {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname.replace(/^www\./, '');
    } catch {
      return 'Unknown Source';
    }
  }

  /**
   * Reject URLs pointing to local/private networks to prevent SSRF (SEC-09), by the rules of the
   * `recipe-proxy` function
   */
  private isSsrfTarget(url: string): boolean {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return host === 'localhost' || /\.(localhost|local|internal)$/.test(host) || (isIpLiteral(host) && isPrivateAddress(host));
    } catch {
      return true; // treat malformed URLs as unsafe
    }
  }

  /**
   * Fetch the page through the `recipe-proxy` Supabase Edge Function.
   * Returns null when the function cannot serve the request (not deployed, signed out, the site
   * failed) so the caller can fall back. A URL the function refuses as unsafe is an error, and is
   * never retried through third-party proxies.
   */
  private async fetchViaRecipeFunction(url: string): Promise<string | null> {
    const supabase = this.auth?.getSupabaseClient();
    if (!supabase || !this.auth?.isAuthenticated()) {
      return null;
    }
    try {
      const { data, error } = await supabase.functions.invoke('recipe-proxy', { body: { url } });
      if (!error) {
        return typeof data?.html === 'string' && data.html.length > 0 ? data.html : null;
      }
      const response = (error as { context?: Response }).context;
      if (response?.status === 400) {
        const body = await response.json().catch(() => null);
        throw new RecipeUrlRejectedError(body?.error ?? 'This URL cannot be imported');
      }
      return null;
    } catch (error) {
      if (error instanceof RecipeUrlRejectedError) throw error;
      console.warn('Recipe fetch function unavailable, using fallback proxies', error);
      return null;
    }
  }

  /**
   * Fetch URL with multiple CORS proxy fallbacks
   */
  private async fetchWithFallback(url: string): Promise<string> {
    // Block requests to private/local networks (SEC-09 SSRF protection)
    if (this.isSsrfTarget(url)) {
      throw new UserFacingError('Recipe import does not support local or private network URLs', 'recipes.importPrivateUrl');
    }

    // Prefer PantryPal's own fetcher, which keeps the URL away from third parties.
    const firstParty = await this.fetchViaRecipeFunction(url);
    if (firstParty !== null) {
      return firstParty;
    }

    // All proxy URLs use encodeURIComponent so special chars are handled correctly (BUG-24)
    const proxies = [
      `https://corsproxy.io/?${encodeURIComponent(url)}`,
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
      `https://cors-anywhere.herokuapp.com/${encodeURIComponent(url)}`,
    ];

    let lastError: any = null;

    for (const proxyUrl of proxies) {
      try {
        console.log(`Trying to fetch recipe from: ${proxyUrl}`);

        const html = await firstValueFrom(
          this.http.get(proxyUrl, {
            responseType: 'text',
            headers: {
              'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            },
          })
        );

        if (html && html.length > 0) {
          console.log('Successfully fetched recipe HTML');
          return html;
        }
      } catch (error: any) {
        console.warn(`CORS proxy ${proxyUrl} failed:`, error.message);
        lastError = error;
        // Continue to next proxy
      }
    }

    // All proxies failed
    throw new Error(
      `Failed to fetch recipe from all CORS proxies. This may be due to:\n` +
      `1. The website blocking automated requests\n` +
      `2. CORS proxy services being temporarily unavailable\n` +
      `3. Invalid or inaccessible URL\n\n` +
      `Please try:\n` +
      `- A different recipe website\n` +
      `- Copying the recipe manually\n` +
      `- Trying again later\n\n` +
      `Last error: ${lastError?.message || 'Unknown error'}`
    );
  }

  /**
   * Parse ingredients with quantities
   */
  parseIngredientsWithQuantities(ingredients: string[]): ParsedIngredient[] {
    return ingredients.map(original => {
      const { quantity, unit, ingredient } = parseIngredientLine(original);
      return { original, quantity, unit, ingredientName: ingredient };
    });
  }

  /**
   * Validate URL format
   */
  isValidUrl(url: string): boolean {
    try {
      new URL(url);
      return !this.isSsrfTarget(url);
    } catch {
      return false;
    }
  }
}
