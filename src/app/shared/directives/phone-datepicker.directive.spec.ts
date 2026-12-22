import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BreakpointObserver } from '@angular/cdk/layout';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepicker, MatDatepickerModule } from '@angular/material/datepicker';
import { BehaviorSubject } from 'rxjs';
import { PhoneDatepickerDirective } from './phone-datepicker.directive';

@Component({
  standalone: true,
  imports: [MatDatepickerModule, PhoneDatepickerDirective],
  template: '<mat-datepicker />',
})
class HostComponent {
  datepicker = viewChild.required<MatDatepicker<Date>>(MatDatepicker);
}

describe('PhoneDatepickerDirective', () => {
  it('uses the touch calendar on phones, and follows a rotation', () => {
    const phone = new BehaviorSubject({ matches: true, breakpoints: {} });
    TestBed.configureTestingModule({
      providers: [provideNativeDateAdapter(), { provide: BreakpointObserver, useValue: { observe: () => phone } }],
    });
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.datepicker().touchUi).toBe(true);

    phone.next({ matches: false, breakpoints: {} });
    expect(fixture.componentInstance.datepicker().touchUi).toBe(false);
  });
});
