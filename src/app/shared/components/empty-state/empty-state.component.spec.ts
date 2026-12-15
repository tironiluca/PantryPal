import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { EmptyStateComponent } from './empty-state.component';

@Component({
  standalone: true,
  imports: [EmptyStateComponent],
  template: `
    <pp-empty-state icon="inventory_2" title="No items yet" [message]="message">
      @if (withAction) {
        <button type="button" class="add">Add item</button>
      }
    </pp-empty-state>
  `,
})
class HostComponent {
  message: string | null = 'Start by adding your first pantry item';
  withAction = true;
}

describe('EmptyStateComponent', () => {
  async function render(setup?: (host: HostComponent) => void) {
    await TestBed.configureTestingModule({ imports: [HostComponent, MatIconTestingModule] }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    setup?.(fixture.componentInstance);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the title, message and projected actions', async () => {
    const el = await render();
    expect(el.querySelector('h3')?.textContent).toBe('No items yet');
    expect(el.querySelector('p')?.textContent).toBe('Start by adding your first pantry item');
    expect(el.querySelector('.empty-state__actions button.add')?.textContent).toBe('Add item');
  });

  it('hides the decorative icon from assistive technology', async () => {
    const el = await render();
    expect(el.querySelector('mat-icon')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('omits the message paragraph when there is none', async () => {
    const el = await render(host => (host.message = null));
    expect(el.querySelector('p')).toBeNull();
  });

  it('renders without actions', async () => {
    const el = await render(host => (host.withAction = false));
    expect(el.querySelector('.empty-state__actions button')).toBeNull();
  });
});
