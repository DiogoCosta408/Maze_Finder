/**
 * main.js — Initialization and render loop.
 *
 * Sets up the Three.js scene with retro rendering (320×240 upscaled),
 * fog, and orchestrates all game modules.
 */

import * as THREE from 'three';
import { GameManager } from './GameManager.js';
import { PlayerController } from './PlayerController.js';
import { RoomGenerator } from './RoomGenerator.js';
import { InteractionManager } from './InteractionManager.js';
import { UIManager } from './UIManager.js';

// ===== CONSTANTS =====
const RENDER_WIDTH = 320;
const RENDER_HEIGHT = 240;

// ===== SCENE SETUP =====
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;

// CSS handles upscaling
canvas.style.width = '100vw';
canvas.style.height = '100vh';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0804);
scene.fog = new THREE.Fog(0x0a0804, 2, 12);

const camera = new THREE.PerspectiveCamera(70, RENDER_WIDTH / RENDER_HEIGHT, 0.1, 20);
camera.position.set(0, 1.6, 3);

// ===== MODULES =====
const uiManager = new UIManager();
const gameManager = new GameManager();
const playerController = new PlayerController(camera, document.body);
const roomGenerator = new RoomGenerator(scene);
const interactionManager = new InteractionManager(camera, uiManager);

// ===== DOOR TRANSITION STATE =====
let isTransitioning = false;
let doorCheckCooldown = 0;

// ===== GAME FUNCTIONS =====

/**
 * Build (or rebuild) the current room based on game state.
 */
function buildRoom(enteredFrom = -1) {
  const winDoor = gameManager.getWinningDoorIndex();
  const hasTarget = gameManager.isTargetInCurrentRoom();

  const { colliders, doorTriggers, interactables } = roomGenerator.generateRoom(
    winDoor,
    hasTarget,
    enteredFrom
  );

  playerController.setColliders(colliders);
  interactionManager.setInteractables(interactables);

  // Store door triggers for checking
  window._doorTriggers = doorTriggers;

  uiManager.updateDoorCounter(gameManager.doorCount, gameManager.maxDoors);
}

/**
 * Handle the player walking through a door.
 */
async function handleDoorTransition(doorIndex) {
  if (isTransitioning) return;
  isTransitioning = true;

  playerController.enabled = false;

  // Fade to black
  await uiManager.fadeToBlack(500);

  // Update game state
  const result = gameManager.transitionDoor(doorIndex);

  if (result === 'gameover') {
    // GAME OVER — player went through too many doors
    uiManager.showMessage('You are lost forever.\nRebooting...');
    gameManager.setState('gameover');

    await sleep(2500);

    uiManager.hideMessage();
    restartGame();
    return;
  }

  // Map the entered door to the "entry direction" in the new room
  // When entering from North (0), in the new room you came from the "South" direction,
  // but since South is always solid, we seal the opposite door.
  // Actually: if player went through North door (index 0), in the new room
  // they emerged from the South side. The South wall is always solid already.
  // But for East/West transitions, we need to seal the opposite wall.
  // Let's map: 0=North→in new room came from South (inherently solid, no seal needed),
  //            1=East→seal West (2), 2=West→seal East (1)
  const sealMap = { 0: -1, 1: 2, 2: 1 };
  const enteredFrom = sealMap[doorIndex] !== undefined ? sealMap[doorIndex] : -1;

  // Reset player position
  playerController.resetPosition(0, 3);
  interactionManager.clearInteractables();

  // Build new room
  buildRoom(enteredFrom);

  // Fade back in
  await uiManager.fadeFromBlack(500);

  playerController.enabled = true;
  isTransitioning = false;
  doorCheckCooldown = 60; // frames cooldown before checking doors again
}

/**
 * Handle player finding the target.
 */
async function handleWin() {
  if (isTransitioning) return;
  isTransitioning = true;

  playerController.enabled = false;
  gameManager.setState('win');

  await uiManager.fadeToBlack(600);

  uiManager.showMessage('Target Acquired.\nYou survive.');

  await sleep(2500);

  uiManager.hideMessage();
  restartGame();
}

/**
 * Restart the game for a new run.
 */
async function restartGame() {
  gameManager.reset();
  interactionManager.clearInteractables();
  interactionManager.isInteracting = false;
  uiManager.closeDialogue();

  playerController.resetPosition(0, 3);
  buildRoom(-1);

  await uiManager.fadeFromBlack(600);

  playerController.enabled = true;
  isTransitioning = false;
}

/**
 * Check if player is inside any door trigger zone.
 */
function checkDoorTriggers() {
  if (isTransitioning || doorCheckCooldown > 0) return;

  const triggers = window._doorTriggers || [];
  const playerPos = camera.position;

  for (const { mesh, doorIndex } of triggers) {
    const triggerPos = mesh.position;
    const dx = Math.abs(playerPos.x - triggerPos.x);
    const dz = Math.abs(playerPos.z - triggerPos.z);

    if (dx < 0.9 && dz < 0.5) {
      handleDoorTransition(doorIndex);
      return;
    }
  }
}

// ===== INTERACTION CALLBACK =====
interactionManager.onTargetFound = () => {
  handleWin();
};

// ===== START BUTTON =====
document.getElementById('start-btn').addEventListener('click', () => {
  uiManager.hideStartScreen();
  playerController.lock();

  // On first lock, start the game
  if (gameManager.state === 'start') {
    gameManager.reset();
    playerController.resetPosition(0, 3);
    buildRoom(-1);
  }
});

// Re-lock on click (when pointer is unlocked during gameplay)
document.addEventListener('click', () => {
  if (gameManager.state === 'playing' && !playerController.isLocked) {
    playerController.lock();
  }
});

// ===== RENDER LOOP =====
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.05); // Cap delta to avoid spiral
  const elapsed = clock.elapsedTime;

  if (gameManager.state === 'playing') {
    // Update player movement
    playerController.update(delta);

    // Update interaction raycaster
    if (!interactionManager.isInteracting) {
      interactionManager.update();
    }

    // Freeze movement during dialogue
    playerController.enabled = !interactionManager.isInteracting && !isTransitioning;

    // Check door triggers
    if (doorCheckCooldown > 0) doorCheckCooldown--;
    checkDoorTriggers();

    // Animate sentinels
    roomGenerator.animateSentinels(elapsed);
  }

  renderer.render(scene, camera);
}

animate();

// ===== UTILITY =====
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ===== HANDLE RESIZE =====
window.addEventListener('resize', () => {
  // We keep the internal resolution fixed, CSS handles stretching
  renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
});
