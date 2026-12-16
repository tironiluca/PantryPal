import { Component, inject, signal, OnInit, DestroyRef, ElementRef, afterRenderEffect, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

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
    TranslocoModule,
    MatIconModule,
    MatButtonModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatChipsModule,
  ],
  templateUrl: './voice-control-overlay.component.html',
  styleUrls: ['./voice-control-overlay.component.scss'],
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

  private stopButton = viewChild('stopButton', { read: ElementRef });
  /** The element that had focus before the overlay opened; it gets focus back on close. */
  private returnFocusTo: HTMLElement | null = null;

  /** Spoken commands are English only (VoiceCommandService), so these stay English in every language. */
  suggestions = ['Go to recipes', 'Add ingredient', 'Search for milk', 'Show inventory'];

  constructor() {
    // Move focus into the overlay when it opens, and back where it was when it closes.
    afterRenderEffect(() => {
      const button = this.stopButton()?.nativeElement;
      if (button) {
        this.returnFocusTo ??= document.activeElement as HTMLElement | null;
        button.focus();
      } else if (this.returnFocusTo) {
        this.returnFocusTo.focus();
        this.returnFocusTo = null;
      }
    });
  }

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
        const success = await this.commandService.executeCommand(command);
        this.voiceService.logCommand(transcript, command.action, success);

        if (success) {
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
    this.currentTranscript.set('');
    this.lastCommand.set(null);
  }

  onOverlayClick(): void {
    this.stopListening();
  }

  onEscape(): void {
    if (this.isListening()) this.stopListening();
  }

  showHelp(): void {
    const commands = this.commandService.getSupportedCommands();
    console.log('=== Voice Commands Help ===');
    commands.forEach(cmd => {
      console.log(`\n${cmd.pattern}: ${cmd.description}`);
      console.log('Examples:');
      cmd.examples.forEach(ex => console.log(`  - "${ex}"`));
    });
    this.snackbar.info(this.transloco.translate('voice.commandsLogged'));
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
