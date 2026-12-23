import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { signal } from '@angular/core';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { Subject } from 'rxjs';
import { VoiceControlOverlayComponent } from './voice-control-overlay.component';
import { VoiceService, VoiceTranscript } from '../../core/services/voice.service';
import { VoiceCommandService, ParsedCommand } from '../../core/services/voice-command.service';
import { SnackbarService } from '../../core/services/snackbar.service';
import { translocoTesting } from '../../../testing/transloco-testing';

describe('VoiceControlOverlayComponent', () => {
  let fixture: ComponentFixture<VoiceControlOverlayComponent>;
  let component: VoiceControlOverlayComponent;
  let transcript$: Subject<VoiceTranscript>;
  let error$: Subject<string>;
  let voiceSpy: {
    listening: ReturnType<typeof signal>;
    transcript$: Subject<VoiceTranscript>;
    error$: Subject<string>;
    stopListening: ReturnType<typeof vi.fn>;
    logCommand: ReturnType<typeof vi.fn>;
  };
  let commandSpy: { parseCommand: ReturnType<typeof vi.fn>; executeCommand: ReturnType<typeof vi.fn>; examples: string[] };
  let snackbarSpy: { warning: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    transcript$ = new Subject<VoiceTranscript>();
    error$ = new Subject<string>();
    voiceSpy = { listening: signal(true), transcript$, error$, stopListening: vi.fn(), logCommand: vi.fn() };
    commandSpy = {
      parseCommand: vi.fn(),
      executeCommand: vi.fn().mockResolvedValue(true),
      examples: ['Open recipes', 'Find recipe pasta', 'Show commands'],
    };
    snackbarSpy = { warning: vi.fn(), error: vi.fn(), info: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [translocoTesting(), VoiceControlOverlayComponent, MatIconTestingModule],
      providers: [
        { provide: VoiceService, useValue: voiceSpy },
        { provide: VoiceCommandService, useValue: commandSpy },
        { provide: SnackbarService, useValue: snackbarSpy },
        // jsdom has no layout, so the focus trap would find nothing visible to focus.
        {
          provide: InteractivityChecker,
          useValue: { isFocusable: () => true, isTabbable: () => true, isVisible: () => true, isDisabled: () => false },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VoiceControlOverlayComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows nothing while not listening', () => {
    voiceSpy.listening.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.voice-overlay')).toBeNull();
  });

  it('shows the overlay while listening', () => {
    expect(fixture.nativeElement.querySelector('.voice-overlay')).toBeTruthy();
  });

  it('updates the transcript and marks processing for an interim result', () => {
    transcript$.next({ transcript: 'go to recipes', isFinal: false });

    expect(component.currentTranscript()).toBe('go to recipes');
    expect(component.isFinalTranscript()).toBe(false);
    expect(component.isProcessing()).toBe(true);
  });

  it('parses and executes a recognized final command, then logs success', async () => {
    const command: ParsedCommand = { action: 'navigate', target: 'recipes' };
    commandSpy.parseCommand.mockReturnValue(command);
    commandSpy.executeCommand.mockResolvedValue(true);

    transcript$.next({ transcript: 'go to recipes', isFinal: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(commandSpy.parseCommand).toHaveBeenCalledWith('go to recipes');
    expect(commandSpy.executeCommand).toHaveBeenCalledWith(command);
    expect(component.lastCommand()).toEqual(command);
    expect(voiceSpy.logCommand).toHaveBeenCalledWith('go to recipes', 'navigate', true);
    expect(component.isProcessing()).toBe(false);
  });

  it('stops listening shortly after a command executes successfully', async () => {
    vi.useFakeTimers();
    const command: ParsedCommand = { action: 'navigate', target: 'recipes' };
    commandSpy.parseCommand.mockReturnValue(command);
    commandSpy.executeCommand.mockResolvedValue(true);

    transcript$.next({ transcript: 'go to recipes', isFinal: true });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1500);

    expect(voiceSpy.stopListening).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('closes before an "add" command opens its form, so the form keeps the focus', async () => {
    vi.useFakeTimers();
    commandSpy.parseCommand.mockReturnValue({ action: 'add', target: 'recipe' });
    transcript$.next({ transcript: 'add recipe', isFinal: true });

    expect(voiceSpy.stopListening).toHaveBeenCalledTimes(1);
    expect(commandSpy.executeCommand).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(commandSpy.executeCommand).toHaveBeenCalledTimes(1);

    // Someone who starts listening again right away is not cut off.
    await vi.advanceTimersByTimeAsync(2000);
    expect(voiceSpy.stopListening).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('does not stop listening when the command failed to execute', async () => {
    vi.useFakeTimers();
    const command: ParsedCommand = { action: 'navigate', target: 'recipes' };
    commandSpy.parseCommand.mockReturnValue(command);
    commandSpy.executeCommand.mockResolvedValue(false);

    transcript$.next({ transcript: 'go to recipes', isFinal: true });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1500);

    expect(voiceSpy.stopListening).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('warns and logs failure when the transcript cannot be parsed', async () => {
    commandSpy.parseCommand.mockReturnValue(null);

    transcript$.next({ transcript: 'gibberish', isFinal: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(snackbarSpy.warning).toHaveBeenCalledWith('Could not understand command. Try again.');
    expect(voiceSpy.logCommand).toHaveBeenCalledWith('gibberish', null, false);
    expect(component.lastCommand()).toBeNull();
  });

  it('shows an error snackbar when processing throws', async () => {
    commandSpy.parseCommand.mockImplementation(() => { throw new Error('boom'); });

    transcript$.next({ transcript: 'go to recipes', isFinal: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(snackbarSpy.error).toHaveBeenCalledWith('Failed to process voice command');
    expect(component.isProcessing()).toBe(false);
  });

  it('shows a voice-recognition error from the error stream', () => {
    error$.next('network unavailable');
    expect(snackbarSpy.error).toHaveBeenCalledWith('Voice recognition error: network unavailable');
  });

  describe('stopListening', () => {
    it('stops the service and clears transcript/command state', () => {
      component.currentTranscript.set('something');
      component.lastCommand.set({ action: 'navigate' });

      component.stopListening();

      expect(voiceSpy.stopListening).toHaveBeenCalled();
      expect(component.currentTranscript()).toBe('');
      expect(component.lastCommand()).toBeNull();
    });
  });

  describe('onOverlayClick', () => {
    it('stops listening', () => {
      component.onOverlayClick();
      expect(voiceSpy.stopListening).toHaveBeenCalled();
    });
  });

  describe('keyboard and screen readers (U8)', () => {
    it('is a labelled modal dialog', () => {
      const dialog = fixture.nativeElement.querySelector('.voice-container');
      expect(dialog.getAttribute('role')).toBe('dialog');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.getAttribute('aria-label')).toBe('Listening...');
    });

    it('closes on Escape', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(voiceSpy.stopListening).toHaveBeenCalled();
    });

    it('ignores Escape while closed', () => {
      voiceSpy.listening.set(false);
      fixture.detectChanges();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(voiceSpy.stopListening).not.toHaveBeenCalled();
    });

    it('a click inside the panel does not close it; a click on the backdrop does', () => {
      fixture.nativeElement.querySelector('.listening-text').click();
      expect(voiceSpy.stopListening).not.toHaveBeenCalled();
      fixture.nativeElement.querySelector('.voice-overlay').click();
      expect(voiceSpy.stopListening).toHaveBeenCalled();
    });

    it('moves focus to the stop button on open and back to the trigger on close', async () => {
      voiceSpy.listening.set(false);
      fixture.detectChanges();
      const trigger = document.createElement('button');
      document.body.append(trigger, fixture.nativeElement);
      trigger.focus();

      // TestBed.tick() runs change detection and the after-render hooks, like the app does.
      voiceSpy.listening.set(true);
      TestBed.tick();
      await fixture.whenStable();
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Stop listening');

      voiceSpy.listening.set(false);
      TestBed.tick();
      await fixture.whenStable();
      expect(document.activeElement).toBe(trigger);

      trigger.remove();
      fixture.nativeElement.remove();
    });
  });

  describe('showHelp', () => {
    const chips = () => Array.from(fixture.nativeElement.querySelectorAll('mat-chip'), chip => (chip as HTMLElement).textContent?.trim());
    const helpButton = () => fixture.nativeElement.querySelector('.controls button[mat-button]') as HTMLButtonElement | null;

    it('lists everything that can be said', () => {
      expect(chips()).toHaveLength(4);
      helpButton()!.click();
      fixture.detectChanges();
      expect(chips()).toEqual(commandSpy.examples);
      expect(helpButton()).toBeNull();
    });

    it('does the same when asked aloud, stays open, and starts short again the next time', async () => {
      vi.useFakeTimers();
      commandSpy.parseCommand.mockReturnValue({ action: 'help' });
      transcript$.next({ transcript: 'show commands', isFinal: true });
      voiceSpy.listening.set(false); // The browser stops after each sentence.
      await vi.advanceTimersByTimeAsync(2000);
      fixture.detectChanges();
      expect(chips()).toEqual(commandSpy.examples);
      expect(fixture.nativeElement.querySelector('.controls button').getAttribute('aria-label')).toBe('Close');

      component.onEscape();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.voice-overlay')).toBeNull();
      voiceSpy.listening.set(true);
      fixture.detectChanges();
      expect(chips()).toHaveLength(4);
      vi.useRealTimers();
    });
  });

  describe('getCommandIcon', () => {
    it('maps known actions to icons and falls back to mic', () => {
      expect(component.getCommandIcon('navigate')).toBe('navigation');
      expect(component.getCommandIcon('add')).toBe('add_circle');
      expect(component.getCommandIcon('search')).toBe('search');
      expect(component.getCommandIcon('show')).toBe('visibility');
      expect(component.getCommandIcon('help')).toBe('help');
      expect(component.getCommandIcon('unknown')).toBe('mic');
    });
  });

  describe('getCommandLabel', () => {
    it('combines action and target, replacing dashes with spaces', () => {
      expect(component.getCommandLabel({ action: 'navigate', target: 'meal-plan' })).toBe('navigate meal plan');
    });

    it('falls back to just the action when there is no target', () => {
      expect(component.getCommandLabel({ action: 'help' })).toBe('help');
    });
  });
});
