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

  const isCursed = gameManager.state === 'cursed';
  let colliders, doorTriggers, interactables;

  if (isCursed) {
    // Render the special cursed room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateCursedRoom());
  } else {
    // Only pass cursed idx if doorCount === 2 and we're off the winning path
    const cursedIdx = (gameManager.doorCount === 2 && !gameManager.onWinningPath)
      ? gameManager.cursedDoorIndex
      : -1;

    // Render normal room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateRoom(
      winDoor,
      hasTarget,
      enteredFrom,
      cursedIdx
    ));
  }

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

  // Reset player position
  playerController.resetPosition(0, 3);
  interactionManager.clearInteractables();

  // If cursed, the logic still proceeds by building the room
  // but buildRoom() checks gameManager.state
  buildRoom(-1);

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

interactionManager.onCursedTargetFound = () => {
  handleEldritchSequence();
};

// ===== ELDRITCH SEQUENCE =====
let starsGroup = null;
let eyesGroup = null;
let eyesAnim = false;
let clockStart = 0;
let isOuterSpace = false;

function createCreepyEye() {
  const eye = new THREE.Group();

  // 10x bigger than previous iteration
  const scleraGeo = new THREE.SphereGeometry(1500, 32, 32);
  const scleraMat = new THREE.MeshBasicMaterial({ color: 0xddccaa });
  const sclera = new THREE.Mesh(scleraGeo, scleraMat);

  const irisGeo = new THREE.SphereGeometry(450, 32, 16);
  const irisMat = new THREE.MeshBasicMaterial({ color: 0xff3300 });
  const iris = new THREE.Mesh(irisGeo, irisMat);
  iris.position.z = 1250;

  const pupilGeo = new THREE.SphereGeometry(150, 16, 16);
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const pupil = new THREE.Mesh(pupilGeo, pupilMat);
  pupil.position.z = 1600;
  // Make it a horizontal goat's pupil
  pupil.scale.set(2.5, 0.4, 1);

  eye.add(sclera);
  eye.add(iris);
  eye.add(pupil);
  return eye;
}

function createCreepySmile() {
  const smileGroup = new THREE.Group();
  const teethCount = 50;
  const radius = 3800; // smile width will be double the radius

  for (let i = 0; i < teethCount; i++) {
    let progress = i / (teethCount - 1);
    let angle = Math.PI - progress * Math.PI;

    // taper sizes at the corners
    let sizeFactor = Math.sin(progress * Math.PI); // 0 at edges, 1 at center

    const toothGeo = new THREE.ConeGeometry(60 + 40 * sizeFactor, 400 + Math.random() * 500 * sizeFactor, 8);
    const toothMat = new THREE.MeshBasicMaterial({ color: 0xbbaaaa }); // slightly dirty bone

    // Top teeth
    const topTooth = new THREE.Mesh(toothGeo, toothMat);
    topTooth.position.x = Math.cos(angle) * radius;
    topTooth.position.y = -Math.sin(angle) * (radius * 0.3) - 1200;
    topTooth.position.z = (Math.random() - 0.5) * 50;

    topTooth.rotation.z = angle - Math.PI / 2 + (Math.random() - 0.5) * 0.2;
    topTooth.rotation.x = (Math.random() - 0.5) * 0.4;
    topTooth.rotation.y = (Math.random() - 0.5) * 0.4;
    smileGroup.add(topTooth);

    // Bottom teeth
    const bottomTooth = new THREE.Mesh(toothGeo, toothMat);
    bottomTooth.position.x = Math.cos(angle) * radius;
    bottomTooth.position.y = -Math.sin(angle) * (radius * 0.4) - 1600;
    bottomTooth.position.z = (Math.random() - 0.5) * 50;
    bottomTooth.rotation.z = angle + Math.PI / 2 + (Math.random() - 0.5) * 0.2;
    bottomTooth.rotation.x = (Math.random() - 0.5) * 0.4;
    bottomTooth.rotation.y = (Math.random() - 0.5) * 0.4;
    smileGroup.add(bottomTooth);
  }
  return smileGroup;
}

async function handleEldritchSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;
  interactionManager.clearInteractables();
  uiManager.hidePrompt();

  // Start easter egg music for message phase
  const easterAudio = new Audio('assets/easter.mp3');
  easterAudio.loop = true;
  easterAudio.play().catch(e => console.warn('Easter egg audio missing or blocked:', e));

  // Phase 1: Blink and close eyelids
  uiManager.closeEyelids();
  await sleep(1500); // Wait for full close

  // Phase 2: For 10 seconds, only the creepy message in gray font
  const eldritchEl = document.getElementById('eldritch-text');
  eldritchEl.style.animation = 'none';
  eldritchEl.style.color = '#888888';
  eldritchEl.style.textShadow = 'none';
  eldritchEl.style.zIndex = '2000'; // Make sure it sits above the closed eyelids

  uiManager.showEldritchText("Are you alone in the room Carlos?");
  await sleep(10000);

  // Hide the text and prepare geometry behind the closed lids
  uiManager.hideEldritchText();
  eldritchEl.style.cssText = ''; // Safely restore CSS defaults to avoid TypeError crash

  // Mute easterAudio heading into the space sequence
  if (typeof easterAudio !== 'undefined' && !easterAudio.paused) {
    easterAudio.pause();
  }

  // Activate CSS motion blur and glitch effect
  const gameCanvas = document.getElementById('game-canvas');
  gameCanvas.classList.add('cursed-glitch');

  // Make walls vanish
  scene.background = new THREE.Color(0x000000);
  scene.fog = null;
  if (roomGenerator.currentRoomGroup) {
    roomGenerator.currentRoomGroup.visible = false;
  }

  camera.far = 40000;
  camera.updateProjectionMatrix();

  isOuterSpace = true;
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  // Create spherical starfield cage
  const starsGeo = new THREE.BufferGeometry();
  const starsCount = 3000;
  const posArray = new Float32Array(starsCount * 3);
  for (let i = 0; i < starsCount; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 2500 + Math.random() * 500;
    posArray[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    posArray[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    posArray[i * 3 + 2] = r * Math.cos(phi);
  }
  starsGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
  const starsMat = new THREE.PointsMaterial({ color: 0xffffff, size: 6, sizeAttenuation: false });
  starsGroup = new THREE.Points(starsGeo, starsMat);
  scene.add(starsGroup);

  // Phase 3: Eyes and smile setup behind player
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();

  // Spaced an immense distance (starts at 60000)
  eyesGroup = new THREE.Group();
  eyesGroup.position.copy(camera.position).addScaledVector(forward, -60000);
  eyesGroup.position.y = 500;

  // Eyes double the distance
  const leftEye = createCreepyEye();
  leftEye.position.set(-2800, 0, 0);
  eyesGroup.add(leftEye);

  const rightEye = createCreepyEye();
  rightEye.position.set(2800, 0, 0);
  eyesGroup.add(rightEye);

  // Append Smile below
  const smile = createCreepySmile();
  eyesGroup.add(smile);

  // Focus the entity toward the player directly
  eyesGroup.lookAt(camera.position);
  scene.add(eyesGroup);

  // Space audio (egg.mp3) plays purely during the flight segment
  const eggAudio = new Audio('assets/egg.mp3');
  eggAudio.loop = true;
  eggAudio.play().catch(e => console.warn('Egg audio missing or blocked:', e));

  // Phase 4: Lids open, player explores cosmic scene
  uiManager.openEyelids();
  await sleep(1500);

  clockStart = clock.elapsedTime;
  eyesAnim = true;

  playerController.enabled = true;
  await sleep(7500); // 7.5 seconds of outer space chase
  playerController.enabled = false;

  // Phase 5: Re-close and end
  uiManager.closeEyelids();
  await sleep(1500);

  // Cleanup scene
  eyesAnim = false;
  if (typeof eggAudio !== 'undefined' && !eggAudio.paused) {
    eggAudio.pause();
  }
  gameCanvas.classList.remove('cursed-glitch');
  scene.remove(starsGroup);
  scene.remove(eyesGroup);
  scene.background = new THREE.Color(0x0a0804);
  scene.fog = new THREE.Fog(0x0a0804, 2, 12);

  // Restore full environment restrictions
  isOuterSpace = false;
  camera.far = 20;
  renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
  camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
  camera.updateProjectionMatrix();

  // Emulate normal Game Over sequence
  uiManager.fadeOverlay.style.transition = 'none';
  uiManager.fadeOverlay.classList.add('active');

  // Safely open eyelids behind the black fade overlay
  uiManager.openEyelids();

  uiManager.showMessage('You are lost forever.\nRebooting...');
  gameManager.setState('gameover');
  await sleep(2500);
  uiManager.hideMessage();

  restartGame();
}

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
  } else if (gameManager.state === 'cursed') {
    playerController.update(delta);
    if (!interactionManager.isInteracting && !isTransitioning) {
      interactionManager.update();
    }

    // Only lock movement if NOT in outer space
    if (!isOuterSpace) {
      playerController.enabled = !interactionManager.isInteracting && !isTransitioning;
    }
    roomGenerator.animateCursedTarget(elapsed);
  }

  if (eyesAnim && eyesGroup) {
    const t = elapsed - clockStart;
    // Move forward along its LOCAL z axis at an extreme speed to swallow camera
    eyesGroup.translateZ(6666 * delta);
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
  if (isOuterSpace) {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  } else {
    // We keep the internal resolution fixed, CSS handles stretching
    renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
  }
});
