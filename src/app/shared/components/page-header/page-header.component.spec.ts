import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PageHeaderComponent } from './page-header.component';

@Component({
  standalone: true,
  imports: [PageHeaderComponent],
  template: `
    <pp-page-header title="Recipes">
      @if (withStat) { <span ppStat>3 items</span> }
      @if (withAction) { <button ppAction type="button">Import Recipe</button> }
    </pp-page-header>
  `,
})
class HostComponent {
  withStat = true;
  withAction = true;
}

describe('PageHeaderComponent', () => {
  async function render(setup?: (host: HostComponent) => void) {
    await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    setup?.(fixture.componentInstance);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('puts the title and stats on one row and the actions, with their labels, below', async () => {
    const el = await render();
    const row = el.querySelector('.pp-page-header__row')!;
    expect(row.querySelector('h1')?.textContent).toBe('Recipes');
    expect(row.querySelector('[ppStat]')?.textContent).toBe('3 items');
    expect(el.querySelector('.pp-page-header__actions button')?.textContent).toBe('Import Recipe');
  });

  it('leaves the stats and actions containers empty when nothing is projected', async () => {
    const el = await render(host => {
      host.withStat = false;
      host.withAction = false;
    });
    expect(el.querySelector('.pp-page-header__stats')?.children.length).toBe(0);
    expect(el.querySelector('.pp-page-header__actions')?.children.length).toBe(0);
  });
});
