/**
 * main.js — Initialization and render loop.
 *
 * Sets up the Three.js scene with retro rendering (320×240 upscaled),
 * fog, and orchestrates all game modules.
 */

import * as THREE from 'three';
import { GameManager } from './GameManager.js?v=2';
import { PlayerController } from './PlayerController.js?v=2';
import { RoomGenerator } from './RoomGenerator.js?v=3';
import { InteractionManager } from './InteractionManager.js?v=2';
import { UIManager } from './UIManager.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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

// ===== SCP-096 STATE =====
let scpModel = null;
let isBeingChased = false;
let scpHidingDoorIndex = -1;
let scpAudio = null;
window.scpAnimations = null;
window.scpMixer = null;

let mainAudio = null;
let cryingAudio = null;
let wavesAudio = null;
let breathAudio = null;
function stopMainAudio() {
  if (mainAudio && !mainAudio.paused) {
    fadeOutAudio(mainAudio, 1500);
  }
  if (typeof scpAudio !== 'undefined' && scpAudio && !scpAudio.paused) {
    fadeOutAudio(scpAudio, 1500);
  }
  if (cryingAudio && !cryingAudio.paused) {
    fadeOutAudio(cryingAudio, 1500);
  }
  if (wavesAudio && !wavesAudio.paused) {
    fadeOutAudio(wavesAudio, 1500);
  }
}

const gltfLoader = new GLTFLoader();
gltfLoader.load('assets/3D-models/amnesia.glb', (gltf) => {
  scpModel = gltf.scene;
  if (gltf.animations && gltf.animations.length > 0) {
    window.scpAnimations = gltf.animations;
    window.scpMixer = new THREE.AnimationMixer(scpModel);
    const action = window.scpMixer.clipAction(gltf.animations[0]);
    action.play();
    window.scpMixer.update(0.1); // Force first frame so bounds are accurate
  }
  
  // Calculate original size
  const box = new THREE.Box3().setFromObject(scpModel);
  const size = new THREE.Vector3();
  box.getSize(size);
  
  const targetHeight = 1.2;
  const currentHeight = size.y > 0 ? size.y : 1;
  const scaleFactor = targetHeight / currentHeight;
  
  // Multiply instead of overwrite to preserve original native scale
  scpModel.scale.multiplyScalar(scaleFactor);
});

// ===== TWILIGHT STATE =====
const isMirrorTab = new URLSearchParams(window.location.search).has('mirror');
let twilightChannel = null;
let twilightShadowMesh = null;
let twilightEscapeDoor = null;
let twilightEscapeTrigger = null;

// ===== GAME FUNCTIONS =====

/**
 * Build (or rebuild) the current room based on game state.
 */
function buildRoom(enteredFrom = -1) {
  const winDoor = gameManager.getWinningDoorIndex();
  const hasTarget = gameManager.isTargetInCurrentRoom();

  const isCursed = gameManager.state === 'cursed';
  const isPersistence = gameManager.state === 'persistence';
  let colliders, doorTriggers, interactables;

  if (isPersistence) {
    // Render the sealed persistence room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generatePersistenceRoom());
  } else if (gameManager.state === 'island_room') {
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateIslandRoom());
  } else if (gameManager.state === 'scp_room') {
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateScpRoom(scpModel));
  } else if (isCursed) {
    // Render the special cursed room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateCursedRoom());
  } else if (gameManager.state === 'echo') {
    // Render the echo room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateEchoRoom());
  } else if (gameManager.state === 'twilight_room') {
    // Render the twilight hole room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateTwilightHoleRoom());
  } else if (gameManager.state === 'mirage') {
    // Render the mirage room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateMirageRoom());
  } else {
    // Only pass cursed idx if doorCount === 3 and we're off the winning path (Room 4 = last chance)
    const cursedIdx = (gameManager.doorCount === 3 && !gameManager.onWinningPath)
      ? gameManager.cursedDoorIndex
      : -1;

    // Check persistence door for visual hint
    const persistenceIdx = gameManager.getPersistenceDoorIndex();

    // Check echo door for visual hint
    const echoIdx = gameManager.getEchoDoorIndex();

    // Render normal room
    ({ colliders, doorTriggers, interactables } = roomGenerator.generateRoom(
      winDoor,
      gameManager.state === 'ladder_room' ? false : hasTarget,
      enteredFrom,
      cursedIdx,
      persistenceIdx,
      echoIdx,
      gameManager.state === 'ladder_room',
      isBeingChased ? scpHidingDoorIndex : -1,
      scpModel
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

  // If chased and picked the wrong door, jump scare!
  if (isBeingChased && doorIndex === scpHidingDoorIndex) {
    handleScpDeathSequence();
    return;
  }

  // Fade to black
  await uiManager.fadeToBlack(500);

  // Update game state
  const result = gameManager.transitionDoor(doorIndex);

  if (result === 'gameover') {
    // GAME OVER — player went through too many doors or exited mirage manually
    if (window._twilightAudio) {
      fadeOutAudio(window._twilightAudio, 1000);
    }
    
    uiManager.showMessage('You are lost forever.\nRebooting...');
    gameManager.setState('gameover');

    await sleep(2500);

    uiManager.hideMessage();
    restartGame();
    return;
  } else if (result === 'scp_room') {
    stopMainAudio();

    if (twilightChannel) {
      twilightChannel.postMessage({ type: 'win' });
      twilightChannel.close();
      twilightChannel = null;
    }
    
    if (twilightEscapeDoor) { scene.remove(twilightEscapeDoor); twilightEscapeDoor = null; }
    if (twilightEscapeTrigger) { scene.remove(twilightEscapeTrigger); twilightEscapeTrigger = null; }
    if (twilightShadowMesh) { scene.remove(twilightShadowMesh); twilightShadowMesh = null; }
    document.getElementById('game-canvas').classList.remove('twilight-real');
    scene.background = new THREE.Color(0x0a0804);
    camera.far = 40;
    camera.updateProjectionMatrix();
    scene.fog = new THREE.Fog(0x0a0804, 2, 40); // Push fog back to see SCP at 20m

    if (!scpAudio) {
      scpAudio = new Audio("assets/The Whispers Of Xel'lotath.mp3");
      scpAudio.loop = true;
      scpAudio.volume = 0;
    }
    scpAudio.play().catch(e => console.warn('SCP audio failed:', e));
    fadeInAudio(scpAudio, 2000, 0.25);

    if (window.scpMixer && window.scpAnimations) {
      const distressAnim = window.scpAnimations.find(a => a.name === '096_DistressTest');
      if (distressAnim) {
        window.scpMixer.stopAllAction();
        const action = window.scpMixer.clipAction(distressAnim);
        action.play();
      }
    }

    playerController.resetPosition(0, 0, 0);
    interactionManager.clearInteractables();
    buildRoom(-1);
    await uiManager.fadeFromBlack(500);
    playerController.enabled = true;
    isTransitioning = false;
    doorCheckCooldown = 60;
    return;
  } else if (result === 'ladder_room') {
    playerController.resetPosition(0, 3, 0);
    interactionManager.clearInteractables();
    buildRoom(-1);
    await uiManager.fadeFromBlack(500);
    playerController.enabled = true;
    isTransitioning = false;
    doorCheckCooldown = 60;
    return;
  } else if (result === 'twilight_room') {
    // Player ignored the target and went North — take them to the hole room
    playerController.resetPosition(0, 3);
    interactionManager.clearInteractables();
    buildRoom(-1);
    await uiManager.fadeFromBlack(500);
    playerController.enabled = true;
    isTransitioning = false;
    doorCheckCooldown = 60;
    return;
  }

  // Reset player position
  playerController.resetPosition(0, 3, 0);
  interactionManager.clearInteractables();

  if (isBeingChased) {
    // Randomly pick one of the 3 doors that is NOT the enteredFrom
    let options = [0, 1, 2];
    const enteredFromIdx = result === 'ladder_room' ? -1 : (doorIndex === 0 ? 0 : doorIndex === 1 ? 2 : 1);
    options = options.filter(idx => idx !== enteredFromIdx);
    scpHidingDoorIndex = options[Math.floor(Math.random() * options.length)];

    if (window.scpMixer && window.scpAnimations) {
      const idleAnim = window.scpAnimations.find(a => a.name === '096_Idle');
      if (idleAnim) {
        window.scpMixer.stopAllAction();
        const action = window.scpMixer.clipAction(idleAnim);
        action.play();
      }
    }
  }

  // If cursed, the logic still proceeds by building the room
  // but buildRoom() checks gameManager.state
  buildRoom(-1);

  // Fade back in
  await uiManager.fadeFromBlack(500);

  playerController.enabled = true;
  isTransitioning = false;
  doorCheckCooldown = 60; // frames cooldown before checking doors again
}

async function handleScpDeathSequence() {
  playerController.enabled = false;
  
  // Instantly cut all ambient audio to maximize jump scare volume
  if (mainAudio) mainAudio.pause();
  if (scpAudio) scpAudio.pause();
  if (cryingAudio) cryingAudio.pause();
  if (wavesAudio) wavesAudio.pause();
  if (breathAudio) breathAudio.pause();

  // Fade from black immediately so the player can see him down the hall
  uiManager.fadeFromBlack(0);

  if (scpModel) {
    scene.add(scpModel);
    
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    camDir.y = 0;
    camDir.normalize();

    // Use current position instead of teleporting
    const startPos = scpModel.position.clone();
    startPos.y = 0; 
    
    const endPos = camera.position.clone().add(camDir.clone().multiplyScalar(1.2));
    endPos.y = 0;

    scpModel.lookAt(new THREE.Vector3(camera.position.x, 0, camera.position.z));

    if (window.scpMixer && window.scpAnimations) {
      const idleAnim = window.scpAnimations.find(a => a.name === '096_Idle');
      if (idleAnim) {
        window.scpMixer.stopAllAction();
        const action = window.scpMixer.clipAction(idleAnim);
        action.play();
      }
    }

    // Add a dim spotlight to reveal it in the distance
    const revealLight = new THREE.SpotLight(0xffffff, 2.0, 20, Math.PI / 8, 0.5, 1);
    revealLight.position.copy(camera.position);
    revealLight.target = scpModel;
    scene.add(revealLight);
    scene.add(revealLight.target);

    // Pause to let player see it
    await sleep(800);

    if (window.scpMixer && window.scpAnimations) {
      const sprintAnim = window.scpAnimations.find(a => a.name === '096_Sprint');
      if (sprintAnim) {
        window.scpMixer.stopAllAction();
        const action = window.scpMixer.clipAction(sprintAnim);
        action.timeScale = 3.0; // Play 3x faster to match the extreme speed
        action.play();
      }
    }

    // Play jump scare sound multiple times to boost gain
    const scareAudio = new Audio('assets/wrong_door_crossed.mp3');
    scareAudio.play().catch(e => console.warn('Scare audio blocked:', e));
    const scareAudio2 = new Audio('assets/wrong_door_crossed.mp3');
    scareAudio2.play().catch(e => {});
    const scareAudio3 = new Audio('assets/wrong_door_crossed.mp3');
    scareAudio3.play().catch(e => {});

    const runDuration = 350; // sprint duration in ms
    const startTime = performance.now();
    await new Promise((resolve) => {
      function runFrame() {
        const now = performance.now();
        const t = Math.min((now - startTime) / runDuration, 1);
        const easeInCubic = t * t * t;

        scpModel.position.lerpVectors(startPos, endPos, easeInCubic);
        
        if (t < 1) {
          requestAnimationFrame(runFrame);
        } else {
          resolve();
        }
      }
      runFrame();
    });

    scene.remove(revealLight);
    scene.remove(revealLight.target);
  }

  // Flash red light when it reaches the player
  const scareLight = new THREE.PointLight(0xff0000, 10, 10);
  scareLight.name = 'scareLight';
  scareLight.position.copy(camera.position);
  scene.add(scareLight);

  uiManager.showMessage("You were chacinated by the monster.\nGAME OVER", 4000);
  
  await sleep(1500); 

  await uiManager.fadeToBlack(500);

  gameManager.setState('gameover');
  
  await sleep(2500);
  uiManager.hideMessage();
  restartGame();
}

/**
 * Handle player finding the target.
 */
async function handleWin() {
  if (isTransitioning) return;
  isTransitioning = true;
  stopMainAudio();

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
  isBeingChased = false;
  scpHidingDoorIndex = -1;

  if (scpAudio && !scpAudio.paused) {
    fadeOutAudio(scpAudio, 1000);
  }

  if (mainAudio && mainAudio.paused) {
    mainAudio.play().catch(e => console.warn('Main audio play failed:', e));
    fadeInAudio(mainAudio, 2000, 0.25);
  }

  if (scpModel && scpModel.parent === scene) {
    scene.remove(scpModel);
  }

  const oldScareLight = scene.getObjectByName('scareLight');
  if (oldScareLight) {
    scene.remove(oldScareLight);
  }

  camera.far = 20;
  camera.updateProjectionMatrix();
  scene.fog = new THREE.Fog(0x0a0804, 2, 12);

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

    if (doorIndex === 99) {
      // Hole trigger - use wider zone
      if (dx < 1.0 && dz < 1.0) {
        handleTwilightFallSequence();
        return;
      }
    } else if (doorIndex === 98) {
      // White door trigger
      if (dx < 0.9 && dz < 0.8) {
        handleDoorTransition(98);
        return;
      }
    } else if (doorIndex === 100) {
      // Player fell off the island
      const distSq = playerPos.x * playerPos.x + playerPos.z * playerPos.z;
      if (distSq > 64) {
        handleIslandFallSequence();
        return;
      }
    } else if (dx < 0.9 && dz < 0.5) {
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

interactionManager.onPersistenceTargetFound = () => {
  handlePersistenceSequence();
};

interactionManager.onEchoTargetFound = () => {
  handleEchoSequence();
};

interactionManager.onLadderInteract = () => {
  handleLadderSequence();
};

// ===== ISLAND LADDER SEQUENCE =====
async function handleLadderSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;
  stopMainAudio();

  await uiManager.fadeToBlack(1000);
  
  gameManager.setState('island_room');
  interactionManager.clearInteractables();
  uiManager.hidePrompt();

  isOuterSpace = true;
  scene.fog = null;
  camera.far = 5000;

  if (!wavesAudio) {
    wavesAudio = new Audio('assets/sea_waves.mp3');
    wavesAudio.loop = true;
  }
  wavesAudio.volume = 0;
  wavesAudio.play().catch(e => console.warn('Waves audio blocked:', e));
  fadeInAudio(wavesAudio, 2000, 0.5);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  playerController.resetPosition(0, 0, 0);
  buildRoom(-1);

  await uiManager.fadeFromBlack(1000);

  playerController.enabled = true;
  isTransitioning = false;
}

async function handleIslandFallSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;

  if (wavesAudio && !wavesAudio.paused) {
    fadeOutAudio(wavesAudio, 4000);
  }

  const fallDuration = 5000;
  const startY = camera.position.y;
  const endY = -150;
  const startTime = performance.now();

  uiManager.fadeToBlack(fallDuration - 500);

  await new Promise((resolve) => {
    function fallFrame() {
      const now = performance.now();
      const t = Math.min((now - startTime) / fallDuration, 1);
      const eased = t * t;
      camera.position.y = startY + (endY - startY) * eased;
      camera.rotation.z = (Math.random() - 0.5) * t * 0.1;
      if (t < 1) {
        requestAnimationFrame(fallFrame);
      } else {
        camera.rotation.z = 0;
        resolve();
      }
    }
    fallFrame();
  });

  uiManager.showMessage('The abyss consumes you.\nRebooting...');
  gameManager.setState('gameover');

  isOuterSpace = false;
  camera.far = 20;
  renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
  camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
  camera.updateProjectionMatrix();
  scene.fog = new THREE.Fog(0x0a0804, 2, 12);

  await sleep(2500);

  uiManager.hideMessage();
  restartGame();
}

// ===== ELDRITCH SEQUENCE =====
let starsGroup = null;
let eyesGroup = null;
let eyesAnim = false;
let clockStart = 0;
let isOuterSpace = false;

async function handleEldritchSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;
  stopMainAudio();
  interactionManager.clearInteractables();
  uiManager.hidePrompt();

  // Pre-load the 3D model while sequence plays out
  const loader = new GLTFLoader();
  const easterModelPromise = loader.loadAsync('assets/3D-models/easter_f2.glb').catch(e => {
    console.error('Failed to load easter model:', e);
    return null;
  });

  // Start easter egg music for message phase — fade in over 2s
  const easterAudio = new Audio('assets/easter.mp3');
  easterAudio.loop = true;
  easterAudio.volume = 0;
  easterAudio.play().catch(e => console.warn('Easter egg audio missing or blocked:', e));
  fadeInAudio(easterAudio, 2000);

  // Phase 1: Blink and close eyelids
  uiManager.closeEyelids();
  await sleep(1500); // Wait for full close

  // Phase 2: For 10 seconds, only the creepy message in gray font
  const eldritchEl = document.getElementById('eldritch-text');
  eldritchEl.style.animation = 'none';
  eldritchEl.style.color = '#888888';
  eldritchEl.style.textShadow = 'none';
  eldritchEl.style.zIndex = '2000'; // Make sure it sits above the closed eyelids

  uiManager.showEldritchText("It seems you're alone now...");
  await sleep(10000);

  // Hide the text and prepare geometry behind the closed lids
  uiManager.hideEldritchText();
  eldritchEl.style.cssText = ''; // Safely restore CSS defaults to avoid TypeError crash

  // Fade out easterAudio heading into the space sequence
  fadeOutAudio(easterAudio, 1500);

  // Activate CSS motion blur and glitch effect
  const gameCanvas = document.getElementById('game-canvas');
  gameCanvas.classList.add('cursed-glitch');

  // Make walls vanish
  scene.background = new THREE.Color(0x000000);
  scene.fog = null;
  if (roomGenerator.currentRoomGroup) {
    roomGenerator.currentRoomGroup.visible = false;
  }

  camera.far = 250000; // Entity starts at 200000, needs to be within the far clip plane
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

  // Spaced a vast distance (starts at 200000)
  eyesGroup = new THREE.Group();
  eyesGroup.position.copy(camera.position).addScaledVector(forward, -200000);
  eyesGroup.position.y = 500;

  scene.add(eyesGroup);

  // Directional light from player toward the face
  const faceLight = new THREE.DirectionalLight(0xffffff, 0.5);
  faceLight.position.copy(camera.position);
  faceLight.target = eyesGroup;
  scene.add(faceLight);
  scene.add(faceLight.target);

  const gltf = await easterModelPromise;
  if (gltf) {
    const model = gltf.scene;

    // Auto-scale: 10x bigger than previous (90000 → 900000)
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    const targetSize = 1000000;
    const autoScale = maxDim > 0 ? targetSize / maxDim : 450000;
    model.scale.setScalar(autoScale);
    console.log(`[Easter] auto-scale: ${autoScale.toFixed(2)}`);

    eyesGroup.add(model);
  } else {
    console.error('[Easter] GLB model failed to load — no face will appear.');
  }

  // Face the entity toward the player
  eyesGroup.lookAt(camera.position);

  // Space audio fades in during the flight segment
  const eggAudio = new Audio('assets/egg.mp3');
  eggAudio.loop = true;
  eggAudio.volume = 0;
  eggAudio.play().catch(e => console.warn('Egg audio missing or blocked:', e));
  fadeInAudio(eggAudio, 4000, 0.8); // fade in slowly to 80% volume

  const egg2Audio = new Audio('assets/egg2.mp3');
  egg2Audio.loop = true;
  egg2Audio.volume = 0;
  egg2Audio.play().catch(e => console.warn('Egg2 audio missing or blocked:', e));
  fadeInAudio(egg2Audio, 4000, 1.0); // fade in slowly to full volume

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
  fadeOutAudio(eggAudio, 1000);
  fadeOutAudio(egg2Audio, 1000);
  gameCanvas.classList.remove('cursed-glitch');
  scene.remove(starsGroup);
  scene.remove(eyesGroup);
  scene.remove(faceLight);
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

// ===== PERSISTENCE SEQUENCE =====
const desktopOverlay = document.getElementById('desktop-overlay');

async function handlePersistenceSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;
  stopMainAudio();
  interactionManager.clearInteractables();
  uiManager.hidePrompt();

  // Phase 1: Fade to black
  await uiManager.fadeToBlack(800);

  // Phase 2: Hide game canvas, unlock pointer, show desktop screenshot
  canvas.style.display = 'none';
  document.exitPointerLock();

  // Hide the retro scanline filter + HUD so the desktop looks realistic
  const uiOverlay = document.getElementById('ui-overlay');
  uiOverlay.style.display = 'none';

  // Show the desktop overlay
  desktopOverlay.classList.remove('hidden');
  desktopOverlay.classList.remove('glitch-out');

  // Fade the black overlay out so the desktop is revealed
  // (fade overlay is hidden since ui-overlay is hidden, so just wait a beat)
  await sleep(600);

  // Phase 3: Hold for 10 seconds — player sees their "desktop"
  await sleep(10000);

  // Phase 4: Glitch out transition
  desktopOverlay.classList.add('glitch-out');
  await sleep(500); // glitch animation duration

  // Phase 5: Hide desktop, restore game
  desktopOverlay.classList.add('hidden');
  desktopOverlay.classList.remove('glitch-out');
  canvas.style.display = 'block';
  uiOverlay.style.display = '';

  // Black screen for the message
  uiManager.fadeOverlay.style.transition = 'none';
  uiManager.fadeOverlay.classList.add('active');

  // Show the 4th-wall-breaking message
  uiManager.showMessage("Don't touch that button again.");
  gameManager.setState('gameover');
  await sleep(3500);
  uiManager.hideMessage();

  restartGame();
}

// ===== ECHO SEQUENCE =====
let echoGroup = null;
let echoAnim = false;
let echoClockStart = 0;

async function handleEchoSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;
  stopMainAudio();
  interactionManager.clearInteractables();
  uiManager.hidePrompt();

  // Phase 1: Close eyelids
  uiManager.closeEyelids();
  await sleep(1500);

  // Phase 2: Message in golden text behind eyelids
  const eldritchEl = document.getElementById('eldritch-text');
  eldritchEl.style.animation = 'none';
  eldritchEl.style.color = '#dda030';
  eldritchEl.style.textShadow = '0 0 20px rgba(221, 160, 48, 0.6)';
  eldritchEl.style.zIndex = '2000';

  uiManager.showEldritchText('Every path you didn\'t take... was also you.');
  await sleep(8000);

  uiManager.hideEldritchText();
  eldritchEl.style.cssText = '';

  // Phase 3: Transform into the echo void
  scene.background = new THREE.Color(0x000000);
  scene.fog = null;
  if (roomGenerator.currentRoomGroup) {
    roomGenerator.currentRoomGroup.visible = false;
  }

  camera.far = 200;
  camera.updateProjectionMatrix();

  // Switch to high-res rendering
  isOuterSpace = true; // reuse flag for resize handler
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  // Create echo geometry: ghostly translucent room shells at various positions/rotations
  echoGroup = new THREE.Group();

  const echoMat = new THREE.MeshBasicMaterial({
    color: 0xdda040,
    transparent: true,
    opacity: 0.08,
    wireframe: true
  });

  // Create 6 ghostly echo rooms arranged in a circle
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const radius = 20;
    const roomShell = new THREE.Group();

    // Wireframe walls
    const wallGeo = new THREE.BoxGeometry(10, 3.5, 10);
    const wallMesh = new THREE.Mesh(wallGeo, echoMat.clone());
    wallMesh.material.opacity = 0.04 + Math.random() * 0.06;
    wallMesh.position.y = 1.75;
    roomShell.add(wallMesh);

    // Ghostly door frames
    for (let d = 0; d < 3; d++) {
      const doorFrameGeo = new THREE.BoxGeometry(1.8, 2.6, 0.1);
      const doorFrame = new THREE.Mesh(doorFrameGeo, echoMat.clone());
      doorFrame.material.opacity = 0.1;
      const dAngle = (d / 3) * Math.PI * 2;
      doorFrame.position.set(Math.sin(dAngle) * 4.5, 1.3, Math.cos(dAngle) * 4.5);
      doorFrame.lookAt(new THREE.Vector3(0, 1.3, 0));
      roomShell.add(doorFrame);
    }

    roomShell.position.set(
      Math.cos(angle) * radius,
      (Math.random() - 0.5) * 8,
      Math.sin(angle) * radius
    );
    roomShell.rotation.y = angle + Math.PI;
    echoGroup.add(roomShell);
  }

  // Golden particle trails simulating past player paths
  const trailCount = 2000;
  const tGeo = new THREE.BufferGeometry();
  const tPos = new Float32Array(trailCount * 3);
  for (let i = 0; i < trailCount; i++) {
    // Scatter along circular paths between echo rooms
    const pathAngle = Math.random() * Math.PI * 2;
    const pathR = 5 + Math.random() * 25;
    const pathH = (Math.random() - 0.5) * 12;
    tPos[i * 3] = Math.cos(pathAngle) * pathR;
    tPos[i * 3 + 1] = pathH;
    tPos[i * 3 + 2] = Math.sin(pathAngle) * pathR;
  }
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  const tMat = new THREE.PointsMaterial({
    color: 0xffd060,
    size: 2,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.5
  });
  const trails = new THREE.Points(tGeo, tMat);
  echoGroup.add(trails);

  // Central golden orb (the echo itself)
  const orbGeo = new THREE.SphereGeometry(1.5, 32, 32);
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xffc040,
    transparent: true,
    opacity: 0.3
  });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  orb.position.set(0, 0, 0);
  echoGroup.add(orb);

  // Warm ambient light
  const echoLight = new THREE.PointLight(0xdda040, 2.0, 80);
  echoLight.position.set(0, 3, 0);
  echoGroup.add(echoLight);

  scene.add(echoGroup);

  // Activate kaleidoscope glitch CSS
  const gameCanvas = document.getElementById('game-canvas');
  gameCanvas.classList.add('echo-kaleidoscope');

  // Phase 4: Open eyelids, let the player look around
  uiManager.openEyelids();
  await sleep(1500);

  echoClockStart = clock.elapsedTime;
  echoAnim = true;

  playerController.enabled = true;
  await sleep(8000); // 8 seconds of echo void
  playerController.enabled = false;

  // Phase 5: Second message
  uiManager.closeEyelids();
  await sleep(1500);

  eldritchEl.style.animation = 'none';
  eldritchEl.style.color = '#dda030';
  eldritchEl.style.textShadow = '0 0 20px rgba(221, 160, 48, 0.6)';
  eldritchEl.style.zIndex = '2000';

  uiManager.showEldritchText('You were never lost. You were everywhere.');
  await sleep(5000);

  uiManager.hideEldritchText();
  eldritchEl.style.cssText = '';

  // Phase 6: Cleanup
  echoAnim = false;
  gameCanvas.classList.remove('echo-kaleidoscope');
  scene.remove(echoGroup);
  echoGroup = null;
  scene.background = new THREE.Color(0x0a0804);
  scene.fog = new THREE.Fog(0x0a0804, 2, 12);

  // Restore rendering
  isOuterSpace = false;
  camera.far = 20;
  renderer.setSize(RENDER_WIDTH, RENDER_HEIGHT, false);
  camera.aspect = RENDER_WIDTH / RENDER_HEIGHT;
  camera.updateProjectionMatrix();

  // Show game over message
  uiManager.fadeOverlay.style.transition = 'none';
  uiManager.fadeOverlay.classList.add('active');

  uiManager.openEyelids();

  uiManager.showMessage('The maze remembers.\nRebooting...');
  gameManager.setState('gameover');
  await sleep(2500);
  uiManager.hideMessage();

  restartGame();
}

// ===== TWILIGHT FALL SEQUENCE =====
async function handleTwilightFallSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  playerController.enabled = false;
  stopMainAudio();

  // Animate camera falling downward over 1.5 seconds
  const fallDuration = 1500;
  const startY = camera.position.y;
  const endY = -10;
  const startTime = performance.now();

  await new Promise((resolve) => {
    function fallFrame() {
      const now = performance.now();
      const t = Math.min((now - startTime) / fallDuration, 1);
      // Ease-in quadratic for accelerating fall feel
      const eased = t * t;
      camera.position.y = startY + (endY - startY) * eased;
      // Slight random rotation for disorientation
      camera.rotation.z = (Math.random() - 0.5) * t * 0.3;
      if (t < 1) {
        requestAnimationFrame(fallFrame);
      } else {
        camera.rotation.z = 0;
        resolve();
      }
    }
    fallFrame();
  });

  // Fade to black after the fall
  await uiManager.fadeToBlack(500);

  // Reset camera Y for the twilight sequence
  camera.position.y = 1.6;

  // Now trigger the multi-tab twilight sequence
  gameManager.setState('twilight');
  isTransitioning = false;
  handleTwilightSequence();
}

// ===== TWILIGHT SEQUENCE =====
async function handleTwilightSequence() {
  if (isTransitioning) return;
  isTransitioning = true;
  
  // Player is allowed to move in the original tab now!
  playerController.resetPosition(0, 3, 0);
  playerController.setColliders([]);
  playerController.enabled = true;
  
  interactionManager.clearInteractables();
  uiManager.hidePrompt();

  await uiManager.fadeToBlack(1000);

  const gameCanvas = document.getElementById('game-canvas');
  gameCanvas.classList.add('twilight-real');

  twilightChannel = new BroadcastChannel('twilight-zone');

  window.open(window.location.href + '?mirror=1', '_blank');

  scene.background = new THREE.Color(0x000000);
  scene.fog = null;
  if (roomGenerator.currentRoomGroup) {
    roomGenerator.currentRoomGroup.visible = false;
  }

  const doorGeo = new THREE.BoxGeometry(1.8, 2.6, 0.2);
  const doorMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  twilightEscapeDoor = new THREE.Mesh(doorGeo, doorMat);
  twilightEscapeDoor.position.set(0, 1.3, -8);
  scene.add(twilightEscapeDoor);

  const triggerGeo = new THREE.BoxGeometry(1.8, 2.6, 0.8);
  const triggerMat = new THREE.MeshBasicMaterial({ visible: false });
  twilightEscapeTrigger = new THREE.Mesh(triggerGeo, triggerMat);
  twilightEscapeTrigger.position.set(0, 1.3, -7.6);
  scene.add(twilightEscapeTrigger);

  window._doorTriggers = [{ mesh: twilightEscapeTrigger, doorIndex: 98 }];

  const shadowGeo = new THREE.CylinderGeometry(0.3, 0.3, 1.6);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.6 });
  twilightShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  twilightShadowMesh.position.set(0, 0.8, 0);
  scene.add(twilightShadowMesh);

  twilightChannel.onmessage = (e) => {
    if (e.data.type === 'position' && twilightShadowMesh) {
      twilightShadowMesh.position.x = e.data.x;
      twilightShadowMesh.position.z = e.data.z;
    } else if (e.data.type === 'fell_in_hole') {
      finishTwilightSequence('mirage');
    }
  };

  await uiManager.fadeFromBlack(1000);
  isTransitioning = false;
}

async function finishTwilightSequence(targetState = 'win') {
  if (twilightChannel) {
    twilightChannel.close();
    twilightChannel = null;
  }

  await uiManager.fadeToBlack(1000);

  const gameCanvas = document.getElementById('game-canvas');
  gameCanvas.classList.remove('twilight-real');

  if (twilightEscapeDoor) scene.remove(twilightEscapeDoor);
  if (twilightEscapeTrigger) scene.remove(twilightEscapeTrigger);
  if (twilightShadowMesh) scene.remove(twilightShadowMesh);
  twilightEscapeDoor = null;
  twilightEscapeTrigger = null;
  twilightShadowMesh = null;

  if (targetState === 'mirage') {
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.Fog(0x000000, 2, 12);
    
    gameManager.setState('mirage');
    playerController.resetPosition(0, 1);
    interactionManager.clearInteractables();
    buildRoom(-1);

    // Play music only in the Mirage Room
    const twilightAudio = new Audio('assets/twilight.mp3');
    twilightAudio.loop = true;
    twilightAudio.volume = 0;
    twilightAudio.play().catch(e => console.warn('Twilight audio missing', e));
    fadeInAudio(twilightAudio, 2000, 1.0);
    window._twilightAudio = twilightAudio;

    await uiManager.fadeFromBlack(1500);
    playerController.enabled = true;
    isTransitioning = false;

    // Wait exactly 10 seconds, then reboot automatically if the player hasn't already left
    await sleep(10000);
    if (gameManager.state === 'mirage' && !isTransitioning) {
      isTransitioning = true;
      playerController.enabled = false;
      await uiManager.fadeToBlack(1000);
      
      if (window._twilightAudio) {
        fadeOutAudio(window._twilightAudio, 1000);
      }
      
      uiManager.showMessage('Rebooting...');
      gameManager.setState('gameover');
      
      await sleep(2500);
      uiManager.hideMessage();
      restartGame();
    }
  } else {
    scene.background = new THREE.Color(0x0a0804);
    scene.fog = new THREE.Fog(0x0a0804, 2, 12);
    
    uiManager.showMessage('You survived the Twilight Zone.');
    gameManager.setState('win');
    await sleep(3000);
    uiManager.hideMessage();
    restartGame();
  }
}

function initMirrorMode() {
  document.getElementById('start-screen').style.display = 'none';
  document.getElementById('ui-overlay').style.display = 'none';

  const gameCanvas = document.getElementById('game-canvas');
  gameCanvas.classList.add('twilight-mirror');

  // Dark background with warm golden fog
  scene.background = new THREE.Color(0x0a0500);
  scene.fog = new THREE.Fog(0x0a0500, 5, 40);

  if (roomGenerator.currentRoomGroup) {
    roomGenerator.currentRoomGroup.visible = false;
  }

  // Grid floor for spatial reference
  const gridHelper = new THREE.GridHelper(60, 30, 0xdda030, 0x553010);
  scene.add(gridHelper);

  // Solid dark floor under the grid
  const floorGeo = new THREE.PlaneGeometry(100, 100);
  const floorMat = new THREE.MeshBasicMaterial({ color: 0x1a0f05 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  scene.add(floor);

  // Floating wireframe pillars as landmarks
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0xdda030,
    wireframe: true,
    transparent: true,
    opacity: 0.3
  });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const radius = 12 + Math.random() * 8;
    const height = 3 + Math.random() * 5;
    const pillarGeo = new THREE.CylinderGeometry(0.3, 0.3, height, 6);
    const pillar = new THREE.Mesh(pillarGeo, pillarMat.clone());
    pillar.position.set(
      Math.cos(angle) * radius,
      height / 2,
      Math.sin(angle) * radius
    );
    pillar.material.opacity = 0.15 + Math.random() * 0.2;
    scene.add(pillar);
  }

  // The escape hole in the mirror world
  const holeGeo = new THREE.PlaneGeometry(3, 3);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const mirrorHole = new THREE.Mesh(holeGeo, holeMat);
  mirrorHole.rotation.x = -Math.PI / 2;
  mirrorHole.position.set(0, 0.0, -10); // Placed 10 units north of start
  scene.add(mirrorHole);
  window._mirrorHolePos = mirrorHole.position;

  // Warm point light near the player
  const mirrorLight = new THREE.PointLight(0xdda030, 1.5, 30);
  mirrorLight.position.set(0, 5, 0);
  scene.add(mirrorLight);

  // Dim ambient so the scene isn't pitch black
  const mirrorAmbient = new THREE.AmbientLight(0x201005, 0.8);
  scene.add(mirrorAmbient);

  camera.position.set(0, 1.6, 3);
  playerController.enabled = true;

  // Create a click-to-enter overlay (browser requires a user gesture for pointer lock in popups)
  const mirrorOverlay = document.createElement('div');
  mirrorOverlay.id = 'mirror-overlay';
  mirrorOverlay.style.cssText = `
    position: fixed; inset: 0; z-index: 9999;
    display: flex; align-items: center; justify-content: center;
    background: rgba(0, 0, 0, 0.7); cursor: pointer;
  `;
  mirrorOverlay.innerHTML = `
    <div style="text-align:center; font-family:'VT323',monospace; color:#dda030;">
      <div style="font-size:36px; letter-spacing:6px; text-shadow:0 0 20px rgba(221,160,48,0.6);">
        THE MIRROR WORLD
      </div>
      <div style="font-size:20px; color:#886020; margin-top:16px; animation: promptPulse 1.2s ease-in-out infinite;">
        [ CLICK TO ENTER ]
      </div>
    </div>
  `;
  document.body.appendChild(mirrorOverlay);

  mirrorOverlay.addEventListener('click', () => {
    mirrorOverlay.remove();
    playerController.lock();
  });

  // Also re-lock on canvas click after Esc
  gameCanvas.addEventListener('click', () => {
    if (!playerController.isLocked) {
      playerController.lock();
    }
  });

  twilightChannel = new BroadcastChannel('twilight-zone');
  
  twilightChannel.onmessage = (e) => {
    if (e.data.type === 'win') {
      window.close();
    }
  };
}

// ===== START BUTTON =====
document.getElementById('start-btn').addEventListener('click', () => {
  if (isMirrorTab) return;
  uiManager.hideStartScreen();
  playerController.lock();

  if (!mainAudio) {
    mainAudio = new Audio('assets/Dont cry over spilled milk ll.mp3');
    mainAudio.loop = true;
    mainAudio.volume = 0;
    mainAudio.play().catch(e => console.warn('Main audio failed:', e));
    fadeInAudio(mainAudio, 2000, 0.25);
  }

  // On first lock, start the game
  if (gameManager.state === 'start') {
    gameManager.reset();
    playerController.resetPosition(0, 3);
    buildRoom(-1);
  }
});

// Re-lock on click (when pointer is unlocked during gameplay or space sequence)
document.addEventListener('click', () => {
  if (!playerController.isLocked) {
    if (gameManager.state === 'playing') {
      playerController.lock();
    } else if (gameManager.state === 'cursed' && isOuterSpace) {
      playerController.lock();
    } else if (gameManager.state === 'persistence') {
      playerController.lock();
    } else if (gameManager.state === 'echo') {
      playerController.lock();
    } else if (gameManager.state === 'twilight_room') {
      playerController.lock();
    } else if (gameManager.state === 'twilight') {
      playerController.lock();
    } else if (gameManager.state === 'mirage') {
      playerController.lock();
    }
  }
});

// ===== RENDER LOOP =====
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const delta = Math.min(clock.getDelta(), 0.05); // Cap delta to avoid spiral
  const elapsed = clock.elapsedTime;

  if (isMirrorTab) {
    playerController.update(delta);
    if (twilightChannel && !isTransitioning) {
      twilightChannel.postMessage({
        type: 'position',
        x: camera.position.x,
        z: camera.position.z
      });

      if (window._mirrorHolePos) {
        const dx = Math.abs(camera.position.x - window._mirrorHolePos.x);
        const dz = Math.abs(camera.position.z - window._mirrorHolePos.z);
        if (dx < 1.5 && dz < 1.5) {
          isTransitioning = true;
          playerController.enabled = false;
          // Notify main tab
          twilightChannel.postMessage({ type: 'fell_in_hole' });

          // Fall animation in mirror tab
          const fallDuration = 1000;
          const startY = camera.position.y;
          const endY = -10;
          const startTime = performance.now();

          function fallFrame() {
            const now = performance.now();
            const t = Math.min((now - startTime) / fallDuration, 1);
            const eased = t * t;
            camera.position.y = startY + (endY - startY) * eased;
            if (t < 1) {
              requestAnimationFrame(fallFrame);
            } else {
              window.close();
            }
          }
          fallFrame();
        }
      }
    }
    renderer.render(scene, camera);
    return;
  }

  if (gameManager.state === 'playing' || gameManager.state === 'ladder_room' || gameManager.state === 'scp_room' || gameManager.state === 'twilight') {
    // Look detection for SCP
    if (gameManager.state === 'scp_room' && !isBeingChased && scpModel && !isTransitioning) {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      
      const scpPos = new THREE.Vector3();
      scpModel.getWorldPosition(scpPos);
      
      const toScp = scpPos.clone().sub(camera.position).normalize();
      const dot = camDir.dot(toScp);
      
      if (dot > 0.8) {
        isBeingChased = true;
        
        // 0.1s delay
        setTimeout(() => {
          if (gameManager.state === 'scp_room') {
            uiManager.showMessage("It saw you looking...", 2000);
            setTimeout(() => uiManager.hideMessage(), 2000);

            breathAudio = new Audio('assets/egg.mp3');
            breathAudio.play().catch(e => console.warn('Breath audio blocked:', e));
            
            const scpMesh = scene.getObjectByName('scp_clone');
            if (scpMesh && scpMesh.parent) {
              scpMesh.parent.remove(scpMesh);
            }
          }
        }, 100);
      }
    }

    if (gameManager.state === 'playing' && isBeingChased && scpHidingDoorIndex !== -1 && scpModel && !isTransitioning) {
      if (!cryingAudio) {
        cryingAudio = new Audio('assets/crying_amnesia.mp3');
        cryingAudio.loop = true;
        cryingAudio.volume = 0;
      }
      if (cryingAudio.paused) {
        cryingAudio.play().catch(e => {});
      }
      const scpPos = new THREE.Vector3();
      scpModel.getWorldPosition(scpPos);
      const dist = camera.position.distanceTo(scpPos);
      // SCP is now 20m behind the door. Max distance (opposite door) is ~30m, scp door is ~20m.
      // Use cubic dropoff to make it significantly quieter at the wrong doors.
      let normalizedDist = Math.max(0.0, Math.min(1.0, (dist - 20) / 10));
      let closeness = 1.0 - normalizedDist;
      let vol = 0.15 + Math.pow(closeness, 3) * 0.85;
      cryingAudio.volume = vol;
    } else {
      if (cryingAudio && !cryingAudio.paused) {
        cryingAudio.pause();
      }
    }

    // Update player movement
    playerController.update(delta);

    // Update interaction raycaster
    if (!interactionManager.isInteracting) {
      interactionManager.update();
    }
    
    // Update SCP animations
    if (window.scpMixer) window.scpMixer.update(delta);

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
  } else if (gameManager.state === 'persistence') {
    playerController.update(delta);
    if (!interactionManager.isInteracting && !isTransitioning) {
      interactionManager.update();
    }
    playerController.enabled = !interactionManager.isInteracting && !isTransitioning;
    roomGenerator.animatePersistenceTarget(elapsed);
    roomGenerator.animateSentinels(elapsed);
  } else if (gameManager.state === 'echo') {
    playerController.update(delta);
    if (!interactionManager.isInteracting && !isTransitioning) {
      interactionManager.update();
    }
    if (!echoAnim) {
      playerController.enabled = !interactionManager.isInteracting && !isTransitioning;
    }
    roomGenerator.animateEchoTarget(elapsed);
  } else if (gameManager.state === 'island_room') {
    playerController.update(delta);
    playerController.enabled = !isTransitioning;
    checkDoorTriggers();
  } else if (gameManager.state === 'twilight_room') {
    playerController.update(delta);
    playerController.enabled = !isTransitioning;
    if (doorCheckCooldown > 0) doorCheckCooldown--;
    checkDoorTriggers();
  } else if (gameManager.state === 'mirage') {
    playerController.update(delta);
    playerController.enabled = !isTransitioning;
    if (doorCheckCooldown > 0) doorCheckCooldown--;
    checkDoorTriggers();
    roomGenerator.animateMirageRoom(elapsed);
  } else if (gameManager.state === 'scp_death') {
    if (window.scpMixer) window.scpMixer.update(delta);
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

/** Fade out an HTMLAudioElement over `duration` ms, then pause it. */
function fadeOutAudio(audio, duration = 1000) {
  if (!audio || audio.paused) return;
  const startVolume = audio.volume;
  const step = 50; // ms per tick
  const decrement = startVolume / (duration / step);
  const interval = setInterval(() => {
    audio.volume = Math.max(0, audio.volume - decrement);
    if (audio.volume <= 0) {
      clearInterval(interval);
      audio.pause();
      audio.volume = startVolume; // restore for potential reuse
    }
  }, step);
}

/** Fade in an HTMLAudioElement (already playing at volume 0) over `duration` ms to `targetVolume`. */
function fadeInAudio(audio, duration = 1000, targetVolume = 1.0) {
  if (!audio) return;
  const step = 50;
  const increment = targetVolume / (duration / step);
  const interval = setInterval(() => {
    audio.volume = Math.min(targetVolume, audio.volume + increment);
    if (audio.volume >= targetVolume) clearInterval(interval);
  }, step);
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

// ===== INIT MIRROR MODE =====
if (isMirrorTab) {
  initMirrorMode();
}
