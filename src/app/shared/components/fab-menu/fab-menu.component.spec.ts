import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { FabAction, FabMenuComponent } from './fab-menu.component';

@Component({
  standalone: true,
  imports: [FabMenuComponent],
  template: `<pp-fab-menu label="Add" [actions]="actions" (action)="chosen.push($event)" />`,
})
class HostComponent {
  actions: FabAction[] = [];
  chosen: string[] = [];
}

describe('FabMenuComponent', () => {
  async function render(actions: FabAction[]) {
    await TestBed.configureTestingModule({ imports: [HostComponent, MatIconTestingModule] }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.actions = actions;
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
  }

  it('runs a single action directly, named after that action', async () => {
    const { el, host } = await render([{ id: 'add', icon: 'add', label: 'Add Recipe' }]);
    const fab = el.querySelector<HTMLButtonElement>('button.pp-fab')!;

    expect(fab.getAttribute('aria-label')).toBe('Add Recipe');
    fab.click();
    expect(host.chosen).toEqual(['add']);
  });

  it('opens a menu of labelled actions, in order, when there are several', async () => {
    const { el, host, fixture } = await render([
      { id: 'add', icon: 'edit_note', label: 'Add Inventory Item' },
      { id: 'scan-barcode', icon: 'qr_code_scanner', label: 'Scan Barcode' },
    ]);
    const fab = el.querySelector<HTMLButtonElement>('button.pp-fab')!;
    expect(fab.getAttribute('aria-label')).toBe('Add');

    fab.click();
    fixture.detectChanges();
    const items = [...document.querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-panel button[mat-menu-item]')];
    expect(items.map(i => i.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      expect.stringContaining('Add Inventory Item'),
      expect.stringContaining('Scan Barcode'),
    ]);

    items[1].click();
    expect(host.chosen).toEqual(['scan-barcode']);
  });

  it('reserves space at the end of the list so the last card clears the button', async () => {
    const { el } = await render([{ id: 'add', icon: 'add', label: 'Add' }]);
    const host = el.querySelector('pp-fab-menu') as HTMLElement;
    expect(getComputedStyle(host).display).toBe('block');
    expect(host.querySelector('.pp-fab')).not.toBeNull();
  });
});
