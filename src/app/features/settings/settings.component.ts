import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { LanguageService } from '../../core/services/language.service';
import { TranslocoModule } from '@jsverse/transloco';
import { HouseholdSettingsComponent } from './household-settings.component';
import { BackupSettingsComponent } from './backup-settings.component';
import { SyncSettingsComponent } from './sync-settings.component';

@Component({
  standalone: true,
  selector: 'pp-settings',
  imports: [
    MatCardModule,
    MatFormFieldModule,
    MatSelectModule,
    MatIconModule,
    TranslocoModule,
    HouseholdSettingsComponent,
    BackupSettingsComponent,
    SyncSettingsComponent,
  ],
  templateUrl: './settings.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./settings.component.scss']
})
export class SettingsComponent {
  lang = inject(LanguageService);
}
