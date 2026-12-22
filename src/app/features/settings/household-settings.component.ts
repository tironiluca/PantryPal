import { Component, computed, inject, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatChipsModule } from '@angular/material/chips';
import { MatDividerModule } from '@angular/material/divider';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { HouseholdMember, HouseholdService } from '../../core/services/household.service';
import { AuthService } from '../../core/services/auth.service';
import { ErrorHandlerService } from '../../core/services/error-handler.service';

@Component({
  standalone: true,
  selector: 'pp-household-settings',
  imports: [
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatListModule,
    MatProgressSpinnerModule,
    MatChipsModule,
    MatDividerModule,
    TranslocoModule,
  ],
  templateUrl: './household-settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./household-settings.component.scss'],
})
export class HouseholdSettingsComponent implements OnInit {
  householdService = inject(HouseholdService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);
  private auth = inject(AuthService);

  isOwner = computed(() => this.householdService.household()?.ownerId === this.auth.currentUser()?.id);

  householdName = '';
  inviteEmail = '';

  ngOnInit(): void {
    this.householdService.loadHousehold();
  }

  reload(): void {
    this.householdService.loadHousehold();
  }

  async acceptInvitation(id: string): Promise<void> {
    try {
      await this.householdService.acceptInvitation(id);
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('household.failedJoin'));
    }
  }

  async declineInvitation(id: string): Promise<void> {
    try {
      await this.householdService.declineInvitation(id);
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('household.failedDecline'));
    }
  }

  async removeMember(member: HouseholdMember): Promise<void> {
    try {
      await this.householdService.removeMember(member.userId);
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('household.failedRemove'));
    }
  }

  async createHousehold(): Promise<void> {
    if (!this.householdName.trim()) return;
    try {
      await this.householdService.createHousehold(this.householdName.trim());
      this.householdName = '';
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('household.failedCreate'));
    }
  }

  async invite(): Promise<void> {
    const email = this.inviteEmail.trim();
    if (!email) return;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      this.errorHandler.handleWithMessage(new Error('Invalid email'), this.transloco.translate('household.invalidEmail'), 'Invite member');
      return;
    }
    try {
      await this.householdService.inviteMember(email);
      this.inviteEmail = '';
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('household.failedInvite'));
    }
  }

  async leaveHousehold(): Promise<void> {
    try {
      await this.householdService.leaveHousehold();
    } catch (err) {
      this.errorHandler.handle(err, this.transloco.translate('household.failedLeave'));
    }
  }
}
