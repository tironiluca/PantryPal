import { recipeSteps } from './recipe-steps';

describe('recipeSteps', () => {
  it('reads the list the recipe form stores', () => {
    expect(recipeSteps('["Boil.","Serve."]')).toEqual(['Boil.', 'Serve.']);
  });

  it('splits an imported recipe\'s plain text into paragraphs', () => {
    expect(recipeSteps('Boil the pasta.\n\n Toss it. \nServe.')).toEqual(['Boil the pasta.', 'Toss it.', 'Serve.']);
  });

  it('keeps text that happens to be valid JSON but is not a list', () => {
    expect(recipeSteps('180')).toEqual(['180']);
  });

  it('is empty for a recipe without steps', () => {
    expect([recipeSteps(null), recipeSteps(undefined), recipeSteps(''), recipeSteps('[]')]).toEqual([[], [], [], []]);
  });
});
