import { Injectable } from '@angular/core';
import { BarcodeFormat, BrowserMultiFormatReader } from '@zxing/library';
import { isItemCode } from '../utils/item-code';
import { UserFacingError } from './error-handler.service';

@Injectable({ providedIn: 'root' })
export class BarcodeService {
  private activeCleanup: (() => void) | null = null;

  cancel(): void {
    this.activeCleanup?.();
  }

  async scan(videoEl: HTMLVideoElement): Promise<string | null> {
    // Ensure mobile-compatible attributes
    videoEl.setAttribute('playsinline', 'true');
    videoEl.setAttribute('autoplay', 'true');
    videoEl.setAttribute('muted', 'true');
    videoEl.muted = true;

    const videoConstraints: MediaTrackConstraints = {
      facingMode: 'environment',
      width: { ideal: 1280 },
      height: { ideal: 720 },
    };

    try {
      // Try native BarcodeDetector API first (if available)
      if ('BarcodeDetector' in window) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
        let cancelled = false;
        let streamStopped = false;
        const stopStream = () => {
          if (streamStopped) return;
          streamStopped = true;
          stream.getTracks().forEach(track => track.stop());
        };
        this.activeCleanup = () => {
          cancelled = true;
          stopStream();
        };
        // Wrap in try/finally so the stream is always stopped, even if an exception occurs (BUG-23)
        try {
          videoEl.srcObject = stream;

          try {
            await videoEl.play();
          } catch (playError) {
            console.warn('Video play failed, retrying with muted:', playError);
            videoEl.muted = true;
            await videoEl.play();
          }

          const detector = new (window as any).BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'qr_code']
          });

          const end = Date.now() + 8000;
          while (!cancelled && Date.now() < end) {
            try {
              const bitmap = await createImageBitmap(videoEl as any);
              const codes: { rawValue: string; format?: string }[] = (await detector.detect(bitmap)) ?? [];
              const code = codes.find(({ rawValue, format }) => isItemCode(rawValue, format === 'qr_code'));
              if (code) return code.rawValue;
            } catch (detectionError) {
              // Frame not ready yet, continue
            }
            await new Promise(r => setTimeout(r, 200));
          }
          return null;
        } finally {
          // Stop all tracks so the camera light turns off (stream cleanup for BarcodeDetector path)
          stopStream();
          this.activeCleanup = null;
        }
      }

      // Fallback to ZXing library
      const codeReader = new BrowserMultiFormatReader();

      return new Promise<string | null>((resolve, reject) => {
        let settled = false;
        const timeout = setTimeout(() => {
          finish(null);
        }, 10000);
        const cleanup = () => {
          clearTimeout(timeout);
          codeReader.reset();
          const stream = videoEl.srcObject as MediaStream | null;
          stream?.getTracks().forEach(track => track.stop());
          videoEl.srcObject = null;
          if (this.activeCleanup === cleanup) {
            this.activeCleanup = null;
          }
        };
        const finish = (value: string | null, error?: Error) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (error) reject(error);
          else resolve(value);
        };
        this.activeCleanup = () => finish(null);

        codeReader.decodeFromVideoDevice(null, videoEl, (result, error) => {
          if (result && isItemCode(result.getText(), result.getBarcodeFormat() === BarcodeFormat.QR_CODE)) {
            finish(result.getText());
          } else if (error) {
            // Not found yet, keep scanning
          }
        }).catch(err => {
          console.error('ZXing initialization error:', err);
          finish(null, new UserFacingError('Failed to initialize barcode scanner', 'inventory.scannerFailed'));
        });
      });
    } catch (error) {
      console.error('Barcode scan failed:', error);
      throw new UserFacingError('Failed to access camera. Please check camera permissions.', 'inventory.cameraFailed');
    }
  }
}
