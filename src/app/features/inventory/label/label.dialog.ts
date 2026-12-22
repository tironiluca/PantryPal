import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@jsverse/transloco';
import { ExportService, ItemLabel } from '../../../core/services/export.service';
import { qrPath } from '../../../core/utils/item-code';

export interface LabelDialogData {
  label: ItemLabel;
  /** The code was made just now: it names the item only once the item is saved. */
  unsaved: boolean;
}

/** Shows an item's label as it prints, and prints it (F8). */
@Component({
  standalone: true,
  selector: 'pp-label-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, TranslocoModule],
  templateUrl: './label.dialog.html',
  styleUrls: ['./label.dialog.scss'],
})
export class LabelDialog {
  private exporter = inject(ExportService);

  readonly data = inject<LabelDialogData>(MAT_DIALOG_DATA);
  readonly qr = qrPath(this.data.label.code);

  print(): void {
    this.exporter.printLabel(this.data.label);
  }
}
