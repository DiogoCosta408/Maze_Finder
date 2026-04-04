/**
 * UIManager.js — Manages all UI elements: crosshair, prompts,
 * dialogue box, fade transitions, message screens, and HUD.
 */

export class UIManager {
  constructor() {
    this.crosshair = document.getElementById('crosshair');
    this.interactPrompt = document.getElementById('interact-prompt');
    this.dialogueBox = document.getElementById('dialogue-box');
    this.dialogueName = document.getElementById('dialogue-name');
    this.dialogueOccupation = document.getElementById('dialogue-occupation');
    this.dialogueText = document.getElementById('dialogue-text');
    this.fadeOverlay = document.getElementById('fade-overlay');
    this.messageScreen = document.getElementById('message-screen');
    this.messageText = document.getElementById('message-text');
    this.eldritchText = document.getElementById('eldritch-text');
    this.eyelids = document.getElementById('eyelids');
    this.startScreen = document.getElementById('start-screen');
    this.doorCounter = document.getElementById('door-counter');

    this.isDialogueOpen = false;
  }

  /**
   * Show / hide the "Press E" interaction prompt.
   */
  showPrompt() {
    this.interactPrompt.classList.remove('hidden');
  }

  hidePrompt() {
    this.interactPrompt.classList.add('hidden');
  }

  /**
   * Open a dialogue box with NPC data.
   */
  openDialogue(data) {
    this.dialogueName.textContent = data.name;
    this.dialogueOccupation.textContent = data.occupation;
    this.dialogueText.textContent = data.dialogue;
    this.dialogueBox.classList.remove('hidden');
    this.isDialogueOpen = true;
  }

  closeDialogue() {
    this.dialogueBox.classList.add('hidden');
    this.isDialogueOpen = false;
  }

  /**
   * Update door counter HUD.
   */
  updateDoorCounter(count, max) {
    this.doorCounter.textContent = `Doors: ${count} / ${max}`;
  }

  /**
   * Screen overlay effects for Eldritch mode
   */
  showEldritchText(text) {
    this.eldritchText.textContent = text;
    this.eldritchText.classList.remove('hidden');
  }

  hideEldritchText() {
    this.eldritchText.classList.add('hidden');
  }

  closeEyelids(durationMs = 1500) {
    this.eyelids.classList.add('active');
  }

  openEyelids() {
    this.eyelids.classList.remove('active');
  }

  /**
   * Fade to black, then fade back.
   * Returns a promise that resolves after the full transition.
   */
  fadeToBlack(durationMs = 600) {
    return new Promise((resolve) => {
      this.fadeOverlay.style.transition = `opacity ${durationMs}ms ease`;
      this.fadeOverlay.classList.add('active');
      setTimeout(resolve, durationMs);
    });
  }

  fadeFromBlack(durationMs = 600) {
    return new Promise((resolve) => {
      this.fadeOverlay.style.transition = `opacity ${durationMs}ms ease`;
      this.fadeOverlay.classList.remove('active');
      setTimeout(resolve, durationMs);
    });
  }

  /**
   * Show a message screen (win/lose text).
   */
  showMessage(text) {
    this.messageText.textContent = text;
    this.messageScreen.classList.remove('hidden');
  }

  hideMessage() {
    this.messageScreen.classList.add('hidden');
  }

  /**
   * Hide the start screen.
   */
  hideStartScreen() {
    this.startScreen.classList.add('hidden');
  }

  showStartScreen() {
    this.startScreen.classList.remove('hidden');
  }
}
