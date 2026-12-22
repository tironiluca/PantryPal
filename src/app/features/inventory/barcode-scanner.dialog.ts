import { Component, inject, ViewChild, ElementRef, AfterViewInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { BarcodeService } from '../../core/services/barcode.service';
import { ErrorHandlerService, UserFacingError } from '../../core/services/error-handler.service';

@Component({
  standalone: true,
  selector: 'pp-barcode-scanner-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, TranslocoModule],
  templateUrl: './barcode-scanner.dialog.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./barcode-scanner.dialog.scss']
})
export class BarcodeScannerDialog implements AfterViewInit, OnDestroy {
  @ViewChild('videoEl') videoRef!: ElementRef<HTMLVideoElement>;

  private barcode = inject(BarcodeService);
  private errorHandler = inject(ErrorHandlerService);
  private transloco = inject(TranslocoService);
  private dialogRef = inject(MatDialogRef<BarcodeScannerDialog>);
  private stream: MediaStream | null = null;

  scanning = true;
  error = '';

  async ngAfterViewInit(): Promise<void> {
    try {
      const video = this.videoRef.nativeElement;
      const code = await this.barcode.scan(video);
      this.stream = video.srcObject as MediaStream;
      this.dialogRef.close(code);
    } catch (err: unknown) {
      console.error('Barcode scanner failed', err);
      this.scanning = false;
      // BarcodeService says what failed; anything else is the browser refusing the camera.
      this.error =
        err instanceof UserFacingError
          ? this.errorHandler.detail(err)
          : this.transloco.translate('inventory.cameraFailed');
    }
  }

  ngOnDestroy(): void {
    this.cleanup();
  }

  cancel(): void {
    this.cleanup();
    this.dialogRef.close(null);
  }

  private cleanup(): void {
    this.barcode.cancel();
    const video = this.videoRef?.nativeElement;
    if (video?.srcObject) {
      const stream = video.srcObject as MediaStream;
      stream.getTracks().forEach(t => t.stop());
      video.srcObject = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
  }
}
