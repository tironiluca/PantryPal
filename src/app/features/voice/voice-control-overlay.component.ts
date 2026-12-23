import { Component, computed, inject, signal, OnInit, DestroyRef, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CdkTrapFocus } from '@angular/cdk/a11y';

import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatChipsModule } from '@angular/material/chips';
import { VoiceService, VoiceTranscript } from '../../core/services/voice.service';
import { VoiceCommandService, ParsedCommand } from '../../core/services/voice-command.service';
import { SnackbarService } from '../../core/services/snackbar.service';

import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
@Component({
  selector: 'pp-voice-control-overlay',
  standalone: true,
  imports: [
    CdkTrapFocus,
    TranslocoModule,
    MatIconModule,
    MatButtonModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatChipsModule,
  ],
  templateUrl: './voice-control-overlay.component.html',
  styleUrls: ['./voice-control-overlay.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class VoiceControlOverlayComponent implements OnInit {
  private voiceService = inject(VoiceService);
  private commandService = inject(VoiceCommandService);
  private snackbar = inject(SnackbarService);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);

  isListening = this.voiceService.listening;
  currentTranscript = signal<string>('');
  isFinalTranscript = signal(false);
  isProcessing = signal(false);
  lastCommand = signal<ParsedCommand | null>(null);

  showAll = signal(false);
  /** The browser stops listening after each sentence; the list of commands stays until it is closed. */
  isOpen = computed(() => this.isListening() || this.showAll());
  /** Spoken commands are English only (VoiceCommandService), so these stay English in every language. */
  suggestions = computed(() =>
    this.showAll() ? this.commandService.examples : ['Go to recipes', 'Add ingredient', 'Search for milk', 'Show inventory']
  );

  ngOnInit(): void {
    this.voiceService.transcript$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((transcript: VoiceTranscript) => {
        this.currentTranscript.set(transcript.transcript);
        this.isFinalTranscript.set(transcript.isFinal);

        if (transcript.isFinal) {
          this.processTranscript(transcript.transcript);
        } else {
          this.isProcessing.set(true);
        }
      });

    this.voiceService.error$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((error: string) => {
        const key = `voice.errors.${error}`;
        const detail = this.transloco.translate(key);
        this.snackbar.error(this.transloco.translate('voice.recognitionFailed', { detail: detail === key ? error : detail }));
      });
  }

  private async processTranscript(transcript: string): Promise<void> {
    this.isProcessing.set(true);

    try {
      const command = this.commandService.parseCommand(transcript);

      if (command) {
        this.lastCommand.set(command);
        if (command.action === 'help') {
          this.showHelp();
        } else if (command.action === 'add') {
          // The form takes the focus: close first, as closing gives the focus back to the voice button.
          this.stopListening();
          await new Promise(resolve => setTimeout(resolve));
        }
        const success = await this.commandService.executeCommand(command);
        this.voiceService.logCommand(transcript, command.action, success);

        if (success && command.action !== 'help' && command.action !== 'add') {
          // Close overlay after successful command
          setTimeout(() => {
            this.stopListening();
          }, 1500);
        }
      } else {
        this.snackbar.warning(this.transloco.translate('voice.couldNotUnderstand'));
        this.voiceService.logCommand(transcript, null, false);
      }
    } catch (error) {
      console.error('Failed to process transcript:', error);
      this.snackbar.error(this.transloco.translate('voice.failedProcess'));
    } finally {
      this.isProcessing.set(false);
    }
  }

  stopListening(): void {
    this.voiceService.stopListening();
    this.showAll.set(false);
    this.currentTranscript.set('');
    this.lastCommand.set(null);
  }

  onOverlayClick(): void {
    this.stopListening();
  }

  onEscape(): void {
    if (this.isOpen()) this.stopListening();
  }

  showHelp(): void {
    this.showAll.set(true);
  }

  getCommandIcon(action: string): string {
    const icons: Record<string, string> = {
      navigate: 'navigation',
      add: 'add_circle',
      search: 'search',
      show: 'visibility',
      help: 'help',
    };
    return icons[action] || 'mic';
  }

  getCommandLabel(command: ParsedCommand): string {
    if (command.target) {
      return `${command.action} ${command.target.replace('-', ' ')}`;
    }
    return command.action;
  }
}
