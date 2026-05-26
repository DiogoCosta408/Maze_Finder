/**
 * RoomGenerator.js — Procedural room generation.
 *
 * Creates bunker rooms with walls, floors, ceilings, doors,
 * NPC sentinel cubes, and the target object sphere.
 */

import * as THREE from 'three';
import { generateDialogues } from './dialogue.js?v=2';
import { IntroRoom } from './IntroRoom.js';

// Room dimensions
const ROOM_SIZE = 10;
const WALL_HEIGHT = 3.5;
const WALL_THICKNESS = 0.3;
const DOOR_WIDTH = 1.8;
const DOOR_HEIGHT = 2.6;

// Door positions: North (0), East (1), West (2)
// North = -Z, East = +X, West = -X
const DOOR_CONFIGS = [
  { name: 'North', axis: 'z', sign: -1, wallAxis: 'x', pos: new THREE.Vector3(0, 0, -ROOM_SIZE / 2) },
  { name: 'East', axis: 'x', sign: +1, wallAxis: 'z', pos: new THREE.Vector3(ROOM_SIZE / 2, 0, 0) },
  { name: 'West', axis: 'x', sign: -1, wallAxis: 'z', pos: new THREE.Vector3(-ROOM_SIZE / 2, 0, 0) },
];

/**
 * Create a procedural texture for the material (used for walls/floor/ceiling).
 */
function createBunkerTexture(baseColor, variation, size = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Base fill
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  // Add noise/grime
  for (let i = 0; i < size * size * 0.3; i++) {
    const x = Math.floor(Math.random() * size);
    const y = Math.floor(Math.random() * size);
    const brightness = Math.floor(Math.random() * variation) - variation / 2;
    const r = parseInt(baseColor.slice(1, 3), 16) + brightness;
    const g = parseInt(baseColor.slice(3, 5), 16) + brightness;
    const b = parseInt(baseColor.slice(5, 7), 16) + brightness;
    ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, r))},${Math.max(0, Math.min(255, g))},${Math.max(0, Math.min(255, b))})`;
    ctx.fillRect(x, y, 1, 1);
  }

  // Add some rust streaks
  for (let i = 0; i < 3; i++) {
    const sx = Math.floor(Math.random() * size);
    const sy = Math.floor(Math.random() * size);
    ctx.fillStyle = `rgba(${100 + Math.random() * 60}, ${40 + Math.random() * 30}, ${10 + Math.random() * 20}, 0.3)`;
    ctx.fillRect(sx, sy, 1 + Math.random() * 4, 1 + Math.random() * 8);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export class RoomGenerator {
  constructor(scene) {
    this.scene = scene;
    this.currentRoomGroup = null;
    this.colliders = [];       // Wall meshes for collision
    this.doorTriggers = [];    // { mesh, doorIndex }
    this.interactables = [];   // { mesh, data, type }
    this.lights = [];
  }

  /**
   * Build materials for the room.
   */
  _createMaterials() {
    return {
      wall: new THREE.MeshLambertMaterial({ map: createBunkerTexture('#4a4540', 20) }),
      floor: new THREE.MeshLambertMaterial({ map: createBunkerTexture('#3a3530', 15) }),
      ceiling: new THREE.MeshLambertMaterial({ map: createBunkerTexture('#353028', 12) }),
      door: new THREE.MeshBasicMaterial({ color: 0x000000 }),
      doorFrame: new THREE.MeshLambertMaterial({ color: 0x5a4a35 }),
      sentinel: new THREE.MeshLambertMaterial({ color: 0xd0d0d0, emissive: 0x151515 }),
      target: new THREE.MeshLambertMaterial({ color: 0x40e870, emissive: 0x10a030 }),
    };
  }

  /**
   * Clear the current room from the scene.
   */
  clearRoom() {
    if (this.currentRoomGroup) {
      this.scene.remove(this.currentRoomGroup);
      this.currentRoomGroup.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          if (child.material.map) child.material.map.dispose();
          child.material.dispose();
        }
      });
    }

    // Remove lights
    this.lights.forEach((l) => this.scene.remove(l));
    this.lights = [];

    this.currentRoomGroup = null;
    this.colliders = [];
    this.doorTriggers = [];
    this.interactables = [];
  }

  /**
   * Generate a new room.
   *
   * @param {number} winningDoorIndex — index of the correct door (0,1,2) or -1 if target is here.
   * @param {boolean} hasTarget — whether the target sphere should be placed in this room.
   * @param {number} enteredFrom — door index the player entered from (-1 for first room). That wall becomes solid.
   * @param {number} cursedDoorIndex - Cursed door to render the special sentinel logic for.
   * @returns {{ colliders, doorTriggers, interactables }}
   */
  generateRoom(winningDoorIndex, hasTarget, enteredFrom = -1, cursedDoorIndex = -1, persistenceDoorIndex = -1, echoDoorIndex = -1, hasLadder = false, scpHidingDoorIndex = -1, scpModel = null) {
    this.clearRoom();

    const group = new THREE.Group();
    const mats = this._createMaterials();

    // ===== FLOOR =====
    const floorGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const floor = new THREE.Mesh(floorGeo, mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    group.add(floor);

    // ===== CEILING =====
    if (hasLadder) {
      const HOLE_SIZE = 2.5;
      const halfRoom = ROOM_SIZE / 2;
      const halfHole = HOLE_SIZE / 2;

      const northCeil = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_SIZE, halfRoom - halfHole), mats.ceiling);
      northCeil.rotation.x = Math.PI / 2;
      northCeil.position.set(0, WALL_HEIGHT, -(halfRoom + halfHole) / 2);
      group.add(northCeil);

      const southCeil = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_SIZE, halfRoom - halfHole), mats.ceiling);
      southCeil.rotation.x = Math.PI / 2;
      southCeil.position.set(0, WALL_HEIGHT, (halfRoom + halfHole) / 2);
      group.add(southCeil);

      const sideCeilGeo = new THREE.PlaneGeometry((halfRoom - halfHole), HOLE_SIZE);
      const eastCeil = new THREE.Mesh(sideCeilGeo, mats.ceiling);
      eastCeil.rotation.x = Math.PI / 2;
      eastCeil.position.set((halfRoom + halfHole) / 2, WALL_HEIGHT, 0);
      group.add(eastCeil);

      const westCeil = new THREE.Mesh(sideCeilGeo, mats.ceiling);
      westCeil.rotation.x = Math.PI / 2;
      westCeil.position.set(-(halfRoom + halfHole) / 2, WALL_HEIGHT, 0);
      group.add(westCeil);

      // Void visual above the hole
      const voidGeo = new THREE.PlaneGeometry(HOLE_SIZE, HOLE_SIZE);
      const voidMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
      const voidVisual = new THREE.Mesh(voidGeo, voidMat);
      voidVisual.rotation.x = Math.PI / 2;
      voidVisual.position.set(0, WALL_HEIGHT + 0.1, 0);
      group.add(voidVisual);
    } else {
      const ceilGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
      const ceil = new THREE.Mesh(ceilGeo, mats.ceiling);
      ceil.rotation.x = Math.PI / 2;
      ceil.position.y = WALL_HEIGHT;
      group.add(ceil);
    }

    // ===== SOLID SOUTH WALL (always solid — no backtracking) =====
    const southWall = this._createSolidWall(ROOM_SIZE, WALL_HEIGHT, WALL_THICKNESS, mats.wall);
    southWall.position.set(0, WALL_HEIGHT / 2, ROOM_SIZE / 2);
    group.add(southWall);
    this.colliders.push(southWall);

    // ===== DOOR WALLS (North, East, West) =====
    for (let i = 0; i < 3; i++) {
      const config = DOOR_CONFIGS[i];

      // Determine the opposite mapping: if we entered from door i, it should be the "back" wall.
      // For the first room, enteredFrom is -1 (South wall), so no door is blocked.
      // When entering from a door, that door on the opposite side becomes the south wall.
      // Actually, the design says South is always solid. So we always have 3 doors (N,E,W).
      // But when transitioning, the door they came from should be sealed.
      const isSealed = (i === enteredFrom);

      if (isSealed) {
        // Make this wall solid (sealed behind the player)
        const wall = this._createSolidWallForDoor(config, mats.wall);
        group.add(wall);
        this.colliders.push(wall);
      } else {
        // Wall with door opening
        let doorMat = mats.door;
        if (scpHidingDoorIndex === i) {
          doorMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 });
          
          if (scpModel) {
            let scpPos;
            if (config.axis === 'z') {
              scpPos = new THREE.Vector3(1.2, 0, config.pos.z + (config.sign * 20.0));
            } else {
              scpPos = new THREE.Vector3(config.pos.x + (config.sign * 20.0), 0, 1.2);
            }
            
            scpModel.position.copy(scpPos);
            scpModel.lookAt(new THREE.Vector3(0, 0, 0));
            
            group.add(scpModel);

            const faintLight = new THREE.PointLight(0xffffff, 0.15, 6);
            faintLight.position.copy(scpPos);
            faintLight.position.y += 2.0; 
            faintLight.position.add(new THREE.Vector3(0, 0, -config.sign * 2.0)); // push light slightly towards the room so it illuminates his front
            group.add(faintLight);
          }
        }

        const { wallParts, doorMesh, frameParts } = this._createDoorWall(config, mats, doorMat);
        wallParts.forEach((w) => { group.add(w); this.colliders.push(w); });
        frameParts.forEach((f) => group.add(f));
        group.add(doorMesh);

        // Door trigger zone (thinner, exactly at the wall)
        const triggerGeo = new THREE.BoxGeometry(DOOR_WIDTH, DOOR_HEIGHT, 0.4);
        const triggerMat = new THREE.MeshBasicMaterial({ visible: false });
        const trigger = new THREE.Mesh(triggerGeo, triggerMat);

        if (config.axis === 'z') {
          trigger.position.set(config.pos.x, DOOR_HEIGHT / 2, config.pos.z);
        } else {
          trigger.position.set(config.pos.x, DOOR_HEIGHT / 2, config.pos.z);
        }
        group.add(trigger);
        this.doorTriggers.push({ mesh: trigger, doorIndex: i });
      }
    }

    // ===== DIALOGUES =====
    const dialogues = generateDialogues(winningDoorIndex, hasTarget, cursedDoorIndex, persistenceDoorIndex, echoDoorIndex);

    // ===== SENTINELS (NPCs) next to each non-sealed door =====
    let dialogueIdx = 0;
    for (let i = 0; i < 3; i++) {
      const isSealed = (i === enteredFrom);
      if (isSealed) continue;

      const config = DOOR_CONFIGS[i];
      const isCursedSentinel = (i === cursedDoorIndex);
      const isPersistenceSentinel = (i === persistenceDoorIndex);
      const isEchoSentinel = (i === echoDoorIndex);
      let sentinelMat;
      if (isEchoSentinel) {
        sentinelMat = new THREE.MeshLambertMaterial({ color: 0xc8a020, emissive: 0x604800 });
      } else if (isPersistenceSentinel) {
        sentinelMat = new THREE.MeshLambertMaterial({ color: 0x2040a0, emissive: 0x001040 });
      } else if (isCursedSentinel) {
        sentinelMat = new THREE.MeshLambertMaterial({ color: 0x6a2020, emissive: 0x300000 });
      } else {
        sentinelMat = mats.sentinel;
      }

      if (scpHidingDoorIndex !== -1) { // isDarkRoom
        if (!isEchoSentinel && !isPersistenceSentinel && !isCursedSentinel) {
          sentinelMat = sentinelMat.clone();
          sentinelMat.emissive = new THREE.Color(0x333333);
        }
      }

      const sentinel = this._createSentinel(config, sentinelMat);
      group.add(sentinel);

      if (dialogueIdx < dialogues.length) {
        this.interactables.push({
          mesh: sentinel,
          data: dialogues[dialogueIdx],
          type: 'npc',
        });
        dialogueIdx++;
      }
    }

    // ===== TARGET OBJECT =====
    if (hasTarget) {
      const targetGeo = new THREE.SphereGeometry(0.35, 8, 8);
      const target = new THREE.Mesh(targetGeo, mats.target);
      // Place exactly in the center of the room
      target.position.set(0, 1.2, 0);
      group.add(target);

      // Target light
      const targetLight = new THREE.PointLight(0x40e870, 1.5, 5);
      targetLight.position.copy(target.position);
      targetLight.position.y += 0.5;
      group.add(targetLight);

      this.interactables.push({
        mesh: target,
        data: { name: 'TARGET', occupation: 'Unknown Object', dialogue: 'A strange, pulsating sphere. This must be it.' },
        type: 'target',
      });
    }

    // ===== LADDER OBJECT =====
    if (hasLadder) {
      const ladderGroup = new THREE.Group();
      ladderGroup.position.set(0, 0, 0);

      const railGeo = new THREE.BoxGeometry(0.1, WALL_HEIGHT, 0.1);
      const ladderMat = new THREE.MeshLambertMaterial({ color: 0x5a4a35 });

      const leftRail = new THREE.Mesh(railGeo, ladderMat);
      leftRail.position.set(-0.4, WALL_HEIGHT / 2, 0);
      ladderGroup.add(leftRail);

      const rightRail = new THREE.Mesh(railGeo, ladderMat);
      rightRail.position.set(0.4, WALL_HEIGHT / 2, 0);
      ladderGroup.add(rightRail);

      for (let i = 1; i < 8; i++) {
        const rungGeo = new THREE.BoxGeometry(0.8, 0.05, 0.05);
        const rung = new THREE.Mesh(rungGeo, ladderMat);
        rung.position.set(0, i * (WALL_HEIGHT / 8), 0);
        ladderGroup.add(rung);
      }
      group.add(ladderGroup);

      // Invisible interaction collider box
      const interactGeo = new THREE.BoxGeometry(1.0, WALL_HEIGHT, 0.5);
      const interactMat = new THREE.MeshBasicMaterial({ visible: false });
      const interactMesh = new THREE.Mesh(interactGeo, interactMat);
      interactMesh.position.set(0, WALL_HEIGHT / 2, 0);
      group.add(interactMesh);

      this.interactables.push({
        mesh: interactMesh,
        data: { name: 'Ladder', occupation: 'Way Up', dialogue: 'Climb?' },
        type: 'ladder',
      });
      this.colliders.push(interactMesh);
    }

    // ===== LIGHTING =====
    const isDarkRoom = scpHidingDoorIndex !== -1;

    if (isDarkRoom) {
      const ambient = new THREE.AmbientLight(0x202020, 0.6);
      this.scene.add(ambient);
      this.lights.push(ambient);

      const pointLight = new THREE.PointLight(0x808080, 1.0, ROOM_SIZE * 1.2);
      pointLight.position.set(0, WALL_HEIGHT - 0.5, 0);
      this.scene.add(pointLight);
      this.lights.push(pointLight);
    } else {
      // Central dim point light
      const centerLight = new THREE.PointLight(0xd4a050, 15, ROOM_SIZE * 1.2);
      centerLight.position.set(0, WALL_HEIGHT - 0.3, 0);
      this.scene.add(centerLight);
      this.lights.push(centerLight);

      // Ambient fill
      const ambient = new THREE.AmbientLight(0x1a1510, 0.6);
      this.scene.add(ambient);
      this.lights.push(ambient);

      // Small lights near each door
      for (let i = 0; i < 3; i++) {
        if (i === enteredFrom) continue;
        const config = DOOR_CONFIGS[i];
        const isCursedDoor = (i === cursedDoorIndex);
        const isPersistenceDoor = (i === persistenceDoorIndex);
        const isEchoDoor = (i === echoDoorIndex);
        let lightColor, lightIntensity;
        if (isEchoDoor) {
          lightColor = 0xdda020;
          lightIntensity = 0.9;
        } else if (isPersistenceDoor) {
          lightColor = 0x2255cc;
          lightIntensity = 0.8;
        } else if (isCursedDoor) {
          lightColor = 0xff2200;
          lightIntensity = 0.8;
        } else {
          lightColor = 0xa08040;
          lightIntensity = 0.4;
        }
        const dLight = new THREE.PointLight(lightColor, lightIntensity, 4);
        const lx = config.pos.x * 0.85;
        const lz = config.pos.z * 0.85;
        dLight.position.set(lx, WALL_HEIGHT - 0.5, lz);
        this.scene.add(dLight);
        this.lights.push(dLight);
      }
    }

    this.scene.add(group);
    this.currentRoomGroup = group;

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  /**
   * Generate the SCP-096 trigger room.
   */
  generateScpRoom(scpModel) {
    this.clearRoom();
    const group = new THREE.Group();
    const mats = this._createMaterials();

    // ===== FLOOR =====
    const floorGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const floor = new THREE.Mesh(floorGeo, mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    group.add(floor);

    // ===== CEILING =====
    const ceilGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const ceil = new THREE.Mesh(ceilGeo, mats.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_HEIGHT;
    group.add(ceil);

    // ===== SOLID SOUTH WALL =====
    const southWall = this._createSolidWall(ROOM_SIZE, WALL_HEIGHT, WALL_THICKNESS, mats.wall);
    southWall.position.set(0, WALL_HEIGHT / 2, ROOM_SIZE / 2);
    group.add(southWall);
    this.colliders.push(southWall);

    // ===== DOOR WALLS (North, East, West) =====
    for (let i = 0; i < 3; i++) {
      const config = DOOR_CONFIGS[i];
      const { wallParts, doorMesh, frameParts } = this._createDoorWall(config, mats);
      wallParts.forEach((w) => { group.add(w); this.colliders.push(w); });
      frameParts.forEach((f) => group.add(f));
      group.add(doorMesh);

      const triggerGeo = new THREE.BoxGeometry(DOOR_WIDTH, DOOR_HEIGHT, 0.8);
      const triggerMat = new THREE.MeshBasicMaterial({ visible: false });
      const trigger = new THREE.Mesh(triggerGeo, triggerMat);
      if (config.axis === 'z') {
        trigger.position.set(config.pos.x, DOOR_HEIGHT / 2, config.pos.z * 0.95);
      } else {
        trigger.position.set(config.pos.x * 0.95, DOOR_HEIGHT / 2, config.pos.z);
      }
      group.add(trigger);
      this.doorTriggers.push({ mesh: trigger, doorIndex: i });
    }

    // ===== SCP MODEL =====
    if (scpModel) {
      scpModel.name = 'scp_clone'; // maintain name for vanishing logic
      // SCP stands close to the south wall (z=5) facing North towards the player
      scpModel.position.set(0, 0, 4.5);
      scpModel.rotation.y = Math.PI; 
      
      group.add(scpModel);
    }

    // ===== LIGHTING (DIM) =====
    const ambient = new THREE.AmbientLight(0x202020, 0.6);
    this.scene.add(ambient);
    this.lights.push(ambient);

    const pointLight = new THREE.PointLight(0x808080, 1.0, ROOM_SIZE * 1.2);
    pointLight.position.set(0, WALL_HEIGHT - 0.5, 0);
    this.scene.add(pointLight);
    this.lights.push(pointLight);

    this.scene.add(group);
    this.currentRoomGroup = group;

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  // ===== HELPER: Solid wall =====
  _createSolidWall(width, height, depth, material) {
    const geo = new THREE.BoxGeometry(width, height, depth);
    return new THREE.Mesh(geo, material);
  }

  generateCursedRoom() {
    this.clearRoom();
    const group = new THREE.Group();
    const mats = this._createMaterials();

    // ===== FLOOR =====
    const floorGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const floor = new THREE.Mesh(floorGeo, mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    group.add(floor);

    // ===== CEILING =====
    const ceilGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const ceil = new THREE.Mesh(ceilGeo, mats.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_HEIGHT;
    group.add(ceil);

    // ===== SOLID WALLS (4 sides) =====
    const wallPositions = [
      { axis: 'z', pos: new THREE.Vector3(0, 0, -ROOM_SIZE / 2) },
      { axis: 'x', pos: new THREE.Vector3(ROOM_SIZE / 2, 0, 0) },
      { axis: 'x', pos: new THREE.Vector3(-ROOM_SIZE / 2, 0, 0) },
      { axis: 'z', pos: new THREE.Vector3(0, 0, ROOM_SIZE / 2) }
    ];

    wallPositions.forEach(config => {
      const isZ = config.axis === 'z';
      const w = isZ ? ROOM_SIZE : WALL_THICKNESS;
      const h = WALL_HEIGHT;
      const d = isZ ? WALL_THICKNESS : ROOM_SIZE;
      const geo = new THREE.BoxGeometry(w, h, d);
      const wall = new THREE.Mesh(geo, mats.wall);
      wall.position.set(config.pos.x, h / 2, config.pos.z);
      group.add(wall);
      this.colliders.push(wall);
    });

    // ===== CURSED TARGET =====
    const targetGeo = new THREE.SphereGeometry(0.35, 8, 8);
    const cursedMat = new THREE.MeshLambertMaterial({ color: 0xff0000, emissive: 0xff3300 });
    const target = new THREE.Mesh(targetGeo, cursedMat);
    target.position.set(0, 1.2, 0);
    target.userData.isCursedTarget = true;
    group.add(target);

    // Red light
    const targetLight = new THREE.PointLight(0xff0000, 2.5, 8);
    targetLight.position.copy(target.position);
    group.add(targetLight);

    this.interactables.push({
      mesh: target,
      data: { name: '???', occupation: '...', dialogue: 'It pulses with an unnatural, violent energy.' },
      type: 'cursed_target'
    });

    // Central dim point light
    const centerLight = new THREE.PointLight(0xd4a050, 0.4, ROOM_SIZE * 1.2);
    centerLight.position.set(0, WALL_HEIGHT - 0.3, 0);
    this.scene.add(centerLight);
    this.lights.push(centerLight);

    const ambient = new THREE.AmbientLight(0x1a1510, 0.4);
    this.scene.add(ambient);
    this.lights.push(ambient);

    this.scene.add(group);
    this.currentRoomGroup = group;

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  /**
   * Generate the sealed persistence room with a static dark blue sphere.
   */
  generatePersistenceRoom() {
    this.clearRoom();
    const group = new THREE.Group();
    const mats = this._createMaterials();

    // ===== FLOOR =====
    const floorGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const floor = new THREE.Mesh(floorGeo, mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    group.add(floor);

    // ===== CEILING =====
    const ceilGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const ceil = new THREE.Mesh(ceilGeo, mats.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_HEIGHT;
    group.add(ceil);

    // ===== SOLID WALLS (4 sides) =====
    const wallPositions = [
      { axis: 'z', pos: new THREE.Vector3(0, 0, -ROOM_SIZE / 2) },
      { axis: 'x', pos: new THREE.Vector3(ROOM_SIZE / 2, 0, 0) },
      { axis: 'x', pos: new THREE.Vector3(-ROOM_SIZE / 2, 0, 0) },
      { axis: 'z', pos: new THREE.Vector3(0, 0, ROOM_SIZE / 2) }
    ];

    wallPositions.forEach(config => {
      const isZ = config.axis === 'z';
      const w = isZ ? ROOM_SIZE : WALL_THICKNESS;
      const h = WALL_HEIGHT;
      const d = isZ ? WALL_THICKNESS : ROOM_SIZE;
      const geo = new THREE.BoxGeometry(w, h, d);
      const wall = new THREE.Mesh(geo, mats.wall);
      wall.position.set(config.pos.x, h / 2, config.pos.z);
      group.add(wall);
      this.colliders.push(wall);
    });

    // ===== PERSISTENCE TARGET — Static dark blue sphere =====
    const targetGeo = new THREE.SphereGeometry(0.35, 16, 16);
    const persistenceMat = new THREE.MeshLambertMaterial({ color: 0x1530a0, emissive: 0x0a1860 });
    const target = new THREE.Mesh(targetGeo, persistenceMat);
    target.position.set(0, 1.2, 0);
    target.userData.isPersistenceTarget = true;
    group.add(target);

    // Deep blue light
    const targetLight = new THREE.PointLight(0x2255cc, 2.0, 8);
    targetLight.position.copy(target.position);
    group.add(targetLight);

    this.interactables.push({
      mesh: target,
      data: { name: '???', occupation: '...', dialogue: 'A calm, unwavering sphere. It hums with quiet certainty.' },
      type: 'persistence_target'
    });

    // Dim blue ambient
    const centerLight = new THREE.PointLight(0x1a2050, 0.5, ROOM_SIZE * 1.2);
    centerLight.position.set(0, WALL_HEIGHT - 0.3, 0);
    this.scene.add(centerLight);
    this.lights.push(centerLight);

    const ambient = new THREE.AmbientLight(0x101530, 0.4);
    this.scene.add(ambient);
    this.lights.push(ambient);

    this.scene.add(group);
    this.currentRoomGroup = group;

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  /**
   * Animate the persistence target — gentle emissive pulse, no movement.
   */
  animatePersistenceTarget(time) {
    if (!this.currentRoomGroup) return;
    this.currentRoomGroup.traverse((child) => {
      if (child.userData.isPersistenceTarget && child.material) {
        const pulse = 0.3 + Math.sin(time * 1.5) * 0.15;
        child.material.emissive.setRGB(pulse * 0.04, pulse * 0.1, pulse * 0.4);
      }
    });
  }

  animateCursedTarget(time) {
    if (!this.currentRoomGroup) return;
    this.currentRoomGroup.traverse((child) => {
      if (child.userData.isCursedTarget) {
        child.rotation.y = time * 5.0; // spinning fast
        child.rotation.x = time * 3.0;
        child.position.y = 1.2 + Math.sin(time * 10) * 0.2; // jittery
      }
    });
  }

  /**
   * Generate the sealed echo room with a golden sphere and particle echoes.
   */
  generateEchoRoom() {
    this.clearRoom();
    const group = new THREE.Group();
    const mats = this._createMaterials();

    // ===== FLOOR =====
    const floorGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const floor = new THREE.Mesh(floorGeo, mats.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    group.add(floor);

    // ===== CEILING =====
    const ceilGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const ceil = new THREE.Mesh(ceilGeo, mats.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_HEIGHT;
    group.add(ceil);

    // ===== SOLID WALLS (4 sides) =====
    const wallPositions = [
      { axis: 'z', pos: new THREE.Vector3(0, 0, -ROOM_SIZE / 2) },
      { axis: 'x', pos: new THREE.Vector3(ROOM_SIZE / 2, 0, 0) },
      { axis: 'x', pos: new THREE.Vector3(-ROOM_SIZE / 2, 0, 0) },
      { axis: 'z', pos: new THREE.Vector3(0, 0, ROOM_SIZE / 2) }
    ];

    wallPositions.forEach(config => {
      const isZ = config.axis === 'z';
      const w = isZ ? ROOM_SIZE : WALL_THICKNESS;
      const h = WALL_HEIGHT;
      const d = isZ ? WALL_THICKNESS : ROOM_SIZE;
      const geo = new THREE.BoxGeometry(w, h, d);
      const wall = new THREE.Mesh(geo, mats.wall);
      wall.position.set(config.pos.x, h / 2, config.pos.z);
      group.add(wall);
      this.colliders.push(wall);
    });

    // ===== ECHO TARGET — Golden sphere =====
    const targetGeo = new THREE.SphereGeometry(0.35, 16, 16);
    const echoMat = new THREE.MeshLambertMaterial({ color: 0xdda020, emissive: 0x805000 });
    const target = new THREE.Mesh(targetGeo, echoMat);
    target.position.set(0, 1.2, 0);
    target.userData.isEchoTarget = true;
    group.add(target);

    // Warm amber light
    const targetLight = new THREE.PointLight(0xdda020, 2.5, 8);
    targetLight.position.copy(target.position);
    group.add(targetLight);

    // ===== ECHO PARTICLES — Golden motes orbiting the sphere =====
    const particlesCount = 200;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(particlesCount * 3);
    for (let i = 0; i < particlesCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 1.0 + Math.random() * 2.5;
      const h = (Math.random() - 0.5) * 2.0;
      pPos[i * 3] = Math.cos(angle) * radius;
      pPos[i * 3 + 1] = 1.2 + h;
      pPos[i * 3 + 2] = Math.sin(angle) * radius;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xffd060,
      size: 3,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.7
    });
    const particles = new THREE.Points(pGeo, pMat);
    particles.userData.isEchoParticles = true;
    group.add(particles);

    this.interactables.push({
      mesh: target,
      data: { name: '???', occupation: '...', dialogue: 'It shimmers with the warmth of every path you\'ve walked.' },
      type: 'echo_target'
    });

    // Dim amber ambient
    const centerLight = new THREE.PointLight(0x806020, 0.5, ROOM_SIZE * 1.2);
    centerLight.position.set(0, WALL_HEIGHT - 0.3, 0);
    this.scene.add(centerLight);
    this.lights.push(centerLight);

    const ambient = new THREE.AmbientLight(0x201508, 0.4);
    this.scene.add(ambient);
    this.lights.push(ambient);

    this.scene.add(group);
    this.currentRoomGroup = group;

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  /**
   * Animate the echo target — golden pulse + orbiting particles.
   */
  animateEchoTarget(time) {
    if (!this.currentRoomGroup) return;
    this.currentRoomGroup.traverse((child) => {
      if (child.userData.isEchoTarget && child.material) {
        // Warm golden pulse
        const pulse = 0.5 + Math.sin(time * 2.0) * 0.25;
        child.material.emissive.setRGB(pulse * 0.5, pulse * 0.3, pulse * 0.05);
        child.rotation.y = time * 0.5;
      }
      if (child.userData.isEchoParticles) {
        // Orbit the particles around the center
        child.rotation.y = time * 0.4;
        // Gentle vertical bob
        child.position.y = Math.sin(time * 0.8) * 0.15;
      }
    });
  }

  /**
   * Generate the twilight transitional room — empty room with a hole in the floor.
   * The hole is a trigger zone that the player falls through.
   */
  generateTwilightHoleRoom() {
    this.clearRoom();
    const group = new THREE.Group();
    const mats = this._createMaterials();

    const HOLE_SIZE = 2.5;
    const halfRoom = ROOM_SIZE / 2;
    const halfHole = HOLE_SIZE / 2;

    // ===== FLOOR with hole — 4 floor panels around the center =====
    // North floor strip
    const northFloorGeo = new THREE.PlaneGeometry(ROOM_SIZE, halfRoom - halfHole);
    const northFloor = new THREE.Mesh(northFloorGeo, mats.floor);
    northFloor.rotation.x = -Math.PI / 2;
    northFloor.position.set(0, 0, -(halfRoom + halfHole) / 2);
    group.add(northFloor);

    // South floor strip
    const southFloor = new THREE.Mesh(northFloorGeo.clone(), mats.floor);
    southFloor.rotation.x = -Math.PI / 2;
    southFloor.position.set(0, 0, (halfRoom + halfHole) / 2);
    group.add(southFloor);

    // East floor strip (center band)
    const sideFloorGeo = new THREE.PlaneGeometry((halfRoom - halfHole), HOLE_SIZE);
    const eastFloor = new THREE.Mesh(sideFloorGeo, mats.floor);
    eastFloor.rotation.x = -Math.PI / 2;
    eastFloor.position.set((halfRoom + halfHole) / 2, 0, 0);
    group.add(eastFloor);

    // West floor strip (center band)
    const westFloor = new THREE.Mesh(sideFloorGeo.clone(), mats.floor);
    westFloor.rotation.x = -Math.PI / 2;
    westFloor.position.set(-(halfRoom + halfHole) / 2, 0, 0);
    group.add(westFloor);

    // ===== HOLE visual — dark void plane below floor level =====
    const holeGeo = new THREE.PlaneGeometry(HOLE_SIZE, HOLE_SIZE);
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const holeVisual = new THREE.Mesh(holeGeo, holeMat);
    holeVisual.rotation.x = -Math.PI / 2;
    holeVisual.position.set(0, -0.05, 0);
    group.add(holeVisual);

    // (Rim glow removed per user request)

    // ===== CEILING =====
    const ceilGeo = new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE);
    const ceil = new THREE.Mesh(ceilGeo, mats.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_HEIGHT;
    group.add(ceil);

    // ===== SOLID WALLS (4 sides — sealed room) =====
    const wallPositions = [
      { axis: 'z', pos: new THREE.Vector3(0, 0, -ROOM_SIZE / 2) },
      { axis: 'x', pos: new THREE.Vector3(ROOM_SIZE / 2, 0, 0) },
      { axis: 'x', pos: new THREE.Vector3(-ROOM_SIZE / 2, 0, 0) },
      { axis: 'z', pos: new THREE.Vector3(0, 0, ROOM_SIZE / 2) }
    ];

    wallPositions.forEach(config => {
      const isZ = config.axis === 'z';
      const w = isZ ? ROOM_SIZE : WALL_THICKNESS;
      const h = WALL_HEIGHT;
      const d = isZ ? WALL_THICKNESS : ROOM_SIZE;
      const geo = new THREE.BoxGeometry(w, h, d);
      const wall = new THREE.Mesh(geo, mats.wall);
      wall.position.set(config.pos.x, h / 2, config.pos.z);
      group.add(wall);
      this.colliders.push(wall);
    });

    // ===== HOLE TRIGGER — invisible zone above the hole =====
    const triggerGeo = new THREE.BoxGeometry(HOLE_SIZE * 0.8, 2, HOLE_SIZE * 0.8);
    const triggerMat = new THREE.MeshBasicMaterial({ visible: false });
    const trigger = new THREE.Mesh(triggerGeo, triggerMat);
    trigger.position.set(0, 1.0, 0);
    group.add(trigger);
    // Special door index 99 to signal hole-fall
    this.doorTriggers.push({ mesh: trigger, doorIndex: 99 });

    // ===== LIGHTING — stark, cold dim light =====
    const centerLight = new THREE.PointLight(0xaaaaaa, 0.4, ROOM_SIZE * 1.2);
    centerLight.position.set(0, WALL_HEIGHT - 0.3, 0);
    this.scene.add(centerLight);
    this.lights.push(centerLight);

    const ambient = new THREE.AmbientLight(0x0a0a0a, 0.4);
    this.scene.add(ambient);
    this.lights.push(ambient);

    this.scene.add(group);
    this.currentRoomGroup = group;

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  /**
   * Generate the Mirage Room — a surreal fake reality.
   * Player wakes up here after falling out of the mirror world.
   */
  generateMirageRoom() {
    this.clearRoom();
    
    // Import and create the IntroRoom from facility_horror
    this.mirageIntroRoom = new IntroRoom(this.scene);
    
    // Position offset (0,0,0), autoStartClock=true, isMirage=true, backEndingCount=0
    this.mirageIntroRoom.create(new THREE.Vector3(0, 0, 0), true, true, 0);
    this.currentRoomGroup = this.mirageIntroRoom.roomGroup;

    // The intro room doesn't have standard colliders for our playerController raycast.
    // We add invisible boundary boxes around the 4x4 room to prevent the player from walking out of bounds.
    const wallGeo = new THREE.BoxGeometry(4.2, 3, 0.5);
    const wallMat = new THREE.MeshBasicMaterial({ visible: false });
    
    const backWall = new THREE.Mesh(wallGeo, wallMat); 
    backWall.position.set(0, 1.5, 2.2);
    
    const frontWall = new THREE.Mesh(wallGeo, wallMat); 
    frontWall.position.set(0, 1.5, -2.2);
    
    const sideGeo = new THREE.BoxGeometry(0.5, 3, 4.2);
    const leftWall = new THREE.Mesh(sideGeo, wallMat); 
    leftWall.position.set(-2.2, 1.5, 0);
    
    const rightWall = new THREE.Mesh(sideGeo, wallMat); 
    rightWall.position.set(2.2, 1.5, 0);

    [backWall, frontWall, leftWall, rightWall].forEach(w => {
      this.currentRoomGroup.add(w);
      this.colliders.push(w);
    });

    // Invisible Door Trigger for the North Exit
    // The player must walk through the North door to trigger the reboot sequence
    const triggerGeo = new THREE.BoxGeometry(1.5, 2.6, 0.8);
    const triggerMat = new THREE.MeshBasicMaterial({ visible: false });
    const trigger = new THREE.Mesh(triggerGeo, triggerMat);
    trigger.position.set(0, 1.3, -1.8);
    this.currentRoomGroup.add(trigger);
    
    // Door index 0 is North. GameManager handles the mirage escape.
    this.doorTriggers.push({ mesh: trigger, doorIndex: 0 });

    return {
      colliders: this.colliders,
      doorTriggers: this.doorTriggers,
      interactables: this.interactables,
    };
  }

  animateMirageRoom(time, delta) {
    if (this.mirageIntroRoom) {
      this.mirageIntroRoom.update(delta || 0.016);
    }
  }

  // ===== HELPER: Solid wall at a door position =====
  _createSolidWallForDoor(config, material) {
    const isZ = config.axis === 'z';
    const w = isZ ? ROOM_SIZE : WALL_THICKNESS;
    const h = WALL_HEIGHT;
    const d = isZ ? WALL_THICKNESS : ROOM_SIZE;
    const geo = new THREE.BoxGeometry(w, h, d);
    const wall = new THREE.Mesh(geo, material);
    wall.position.set(config.pos.x, h / 2, config.pos.z);
    return wall;
  }

  // ===== HELPER: Wall with door opening =====
  _createDoorWall(config, mats, doorMaterial = mats.door) {
    const isZ = config.axis === 'z';
    const halfRoom = ROOM_SIZE / 2;
    const halfDoor = DOOR_WIDTH / 2;
    const wallParts = [];
    const frameParts = [];

    if (isZ) {
      // North wall (along X axis) with door hole in center
      // Left section
      const leftW = halfRoom - halfDoor;
      if (leftW > 0.01) {
        const leftGeo = new THREE.BoxGeometry(leftW, WALL_HEIGHT, WALL_THICKNESS);
        const left = new THREE.Mesh(leftGeo, mats.wall);
        left.position.set(-halfRoom + leftW / 2, WALL_HEIGHT / 2, config.pos.z);
        wallParts.push(left);
      }

      // Right section
      const rightW = halfRoom - halfDoor;
      if (rightW > 0.01) {
        const rightGeo = new THREE.BoxGeometry(rightW, WALL_HEIGHT, WALL_THICKNESS);
        const right = new THREE.Mesh(rightGeo, mats.wall);
        right.position.set(halfRoom - rightW / 2, WALL_HEIGHT / 2, config.pos.z);
        wallParts.push(right);
      }

      // Top section (above door)
      const topH = WALL_HEIGHT - DOOR_HEIGHT;
      if (topH > 0.01) {
        const topGeo = new THREE.BoxGeometry(DOOR_WIDTH, topH, WALL_THICKNESS);
        const top = new THREE.Mesh(topGeo, mats.wall);
        top.position.set(0, DOOR_HEIGHT + topH / 2, config.pos.z);
        wallParts.push(top);
      }

      // Door frame strips
      const frameThick = 0.08;
      const leftFrame = new THREE.Mesh(
        new THREE.BoxGeometry(frameThick, DOOR_HEIGHT, WALL_THICKNESS + 0.05),
        mats.doorFrame
      );
      leftFrame.position.set(-halfDoor, DOOR_HEIGHT / 2, config.pos.z);
      frameParts.push(leftFrame);

      const rightFrame = new THREE.Mesh(
        new THREE.BoxGeometry(frameThick, DOOR_HEIGHT, WALL_THICKNESS + 0.05),
        mats.doorFrame
      );
      rightFrame.position.set(halfDoor, DOOR_HEIGHT / 2, config.pos.z);
      frameParts.push(rightFrame);

      const topFrame = new THREE.Mesh(
        new THREE.BoxGeometry(DOOR_WIDTH + frameThick * 2, frameThick, WALL_THICKNESS + 0.05),
        mats.doorFrame
      );
      topFrame.position.set(0, DOOR_HEIGHT, config.pos.z);
      frameParts.push(topFrame);

    } else {
      // East or West wall (along Z axis) with door hole in center
      const leftW = halfRoom - halfDoor;
      if (leftW > 0.01) {
        const leftGeo = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, leftW);
        const left = new THREE.Mesh(leftGeo, mats.wall);
        left.position.set(config.pos.x, WALL_HEIGHT / 2, -halfRoom + leftW / 2);
        wallParts.push(left);
      }

      const rightW = halfRoom - halfDoor;
      if (rightW > 0.01) {
        const rightGeo = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, rightW);
        const right = new THREE.Mesh(rightGeo, mats.wall);
        right.position.set(config.pos.x, WALL_HEIGHT / 2, halfRoom - rightW / 2);
        wallParts.push(right);
      }

      const topH = WALL_HEIGHT - DOOR_HEIGHT;
      if (topH > 0.01) {
        const topGeo = new THREE.BoxGeometry(WALL_THICKNESS, topH, DOOR_WIDTH);
        const top = new THREE.Mesh(topGeo, mats.wall);
        top.position.set(config.pos.x, DOOR_HEIGHT + topH / 2, 0);
        wallParts.push(top);
      }

      // Door frame strips
      const frameThick = 0.08;
      const leftFrame = new THREE.Mesh(
        new THREE.BoxGeometry(WALL_THICKNESS + 0.05, DOOR_HEIGHT, frameThick),
        mats.doorFrame
      );
      leftFrame.position.set(config.pos.x, DOOR_HEIGHT / 2, -halfDoor);
      frameParts.push(leftFrame);

      const rightFrame = new THREE.Mesh(
        new THREE.BoxGeometry(WALL_THICKNESS + 0.05, DOOR_HEIGHT, frameThick),
        mats.doorFrame
      );
      rightFrame.position.set(config.pos.x, DOOR_HEIGHT / 2, halfDoor);
      frameParts.push(rightFrame);

      const topFrame = new THREE.Mesh(
        new THREE.BoxGeometry(WALL_THICKNESS + 0.05, frameThick, DOOR_WIDTH + frameThick * 2),
        mats.doorFrame
      );
      topFrame.position.set(config.pos.x, DOOR_HEIGHT, 0);
      frameParts.push(topFrame);
    }

    // Door mesh (visible darkness beyond)
    let doorMesh;
    if (isZ) {
      const dGeo = new THREE.PlaneGeometry(DOOR_WIDTH, DOOR_HEIGHT);
      doorMesh = new THREE.Mesh(dGeo, doorMaterial);
      doorMesh.position.set(0, DOOR_HEIGHT / 2, config.pos.z + config.sign * 0.01);
      if (config.sign > 0) doorMesh.rotation.y = Math.PI;
    } else {
      const dGeo = new THREE.PlaneGeometry(DOOR_WIDTH, DOOR_HEIGHT);
      doorMesh = new THREE.Mesh(dGeo, doorMaterial);
      doorMesh.position.set(config.pos.x + config.sign * 0.01, DOOR_HEIGHT / 2, 0);
      doorMesh.rotation.y = config.sign > 0 ? -Math.PI / 2 : Math.PI / 2;
    }

    return { wallParts, doorMesh, frameParts };
  }

  // ===== HELPER: Create sentinel NPC cube =====
  _createSentinel(config, material) {
    const cubeGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const sentinel = new THREE.Mesh(cubeGeo, material);

    // Place to the side of the door
    const offset = 1.5;
    if (config.axis === 'z') {
      sentinel.position.set(offset, 1.2, config.pos.z * 0.8);
    } else {
      sentinel.position.set(config.pos.x * 0.8, 1.2, offset);
    }

    // Give it a slow rotation via userData
    sentinel.userData.isSentinel = true;

    return sentinel;
  }

  /**
   * Animate sentinels (call each frame).
   */
  animateSentinels(time) {
    if (!this.currentRoomGroup) return;
    this.currentRoomGroup.traverse((child) => {
      if (child.userData.isSentinel) {
        child.rotation.y = time * 0.8;
        child.rotation.x = Math.sin(time * 0.5) * 0.2;
        child.position.y = 1.2 + Math.sin(time * 1.2) * 0.1;
      }
    });
  }

  generateIslandRoom() {
    this.clearRoom();

    const group = new THREE.Group();

    // Ocean mesh using water.jpg
    const textureLoader = new THREE.TextureLoader();
    const waterTexture = textureLoader.load('textures/water.jpg');
    waterTexture.wrapS = THREE.RepeatWrapping;
    waterTexture.wrapT = THREE.RepeatWrapping;
    waterTexture.repeat.set(16, 16);
    waterTexture.colorSpace = THREE.SRGBColorSpace;
    
    const oceanGeo = new THREE.PlaneGeometry(500, 500);
    const oceanMat = new THREE.MeshLambertMaterial({ map: waterTexture, color: 0x88aaff });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.y = -1.5; 
    group.add(ocean);

    // Island mesh
    const islandGeo = new THREE.CylinderGeometry(8, 6, 2, 32);
    const islandMat = new THREE.MeshLambertMaterial({ color: 0x1a2a1a });
    const island = new THREE.Mesh(islandGeo, islandMat);
    island.position.y = -1; // Top is at y=0
    group.add(island);

    // Campfire
    const fireGroup = new THREE.Group();
    fireGroup.position.set(2, 0, -2); 
    
    // Fire light
    const fireLight = new THREE.PointLight(0xffaa00, 2.5, 30);
    fireLight.position.y = 0.5;
    fireGroup.add(fireLight);

    // Logs
    for (let i = 0; i < 3; i++) {
      const logGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.8);
      const logMat = new THREE.MeshLambertMaterial({ color: 0x3a2a1a });
      const log = new THREE.Mesh(logGeo, logMat);
      log.rotation.x = Math.PI / 2;
      log.rotation.z = (i * Math.PI * 2) / 3;
      log.position.y = 0.05;
      fireGroup.add(log);
    }
    
    // Fire mesh
    const fireGeo = new THREE.ConeGeometry(0.3, 0.6, 4);
    const fireMat = new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.8 });
    const fireMesh = new THREE.Mesh(fireGeo, fireMat);
    fireMesh.position.y = 0.3;
    fireGroup.add(fireMesh);
    
    group.add(fireGroup);

    // Add trees
    for (let i = 0; i < 5; i++) {
      const treeGrp = new THREE.Group();
      
      const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 2);
      const trunkMat = new THREE.MeshLambertMaterial({ color: 0x3a2a1a });
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1;
      treeGrp.add(trunk);
      
      const leavesGeo = new THREE.ConeGeometry(1.5, 3, 8);
      const leavesMat = new THREE.MeshLambertMaterial({ color: 0x0a3a1a });
      const leaves = new THREE.Mesh(leavesGeo, leavesMat);
      leaves.position.y = 2.5;
      treeGrp.add(leaves);
      
      const angle = Math.random() * Math.PI * 2;
      const radius = 2 + Math.random() * 4;
      treeGrp.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      
      group.add(treeGrp);
    }

    // Add rocks
    for (let i = 0; i < 8; i++) {
      const rockGeo = new THREE.DodecahedronGeometry(0.5 + Math.random() * 0.5);
      const rockMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
      const rock = new THREE.Mesh(rockGeo, rockMat);
      const angle = Math.random() * Math.PI * 2;
      const radius = 3 + Math.random() * 4;
      rock.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      rock.rotation.set(Math.random(), Math.random(), Math.random());
      group.add(rock);
    }

    // ===== MOON (From empty-magnetosphere) =====
    const moonLight = new THREE.DirectionalLight(0xccccff, 0.4);
    moonLight.position.set(0, 50, -1000);
    group.add(moonLight);

    const moonGeo = new THREE.SphereGeometry(40, 32, 32);
    const moonTexture = textureLoader.load('assets/moon_2k.jpg');
    const moonMat = new THREE.MeshBasicMaterial({ 
      map: moonTexture, 
      color: 0xffffdd, 
      fog: false 
    });
    const moonMesh = new THREE.Mesh(moonGeo, moonMat);
    moonMesh.position.set(0, 300, -1000);
    group.add(moonMesh);

    // ===== STARS (From empty-magnetosphere) =====
    const count = 5000;
    const MIN_RADIUS = 1500;
    const MAX_RADIUS = 4000;
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      // Spherical distribution
      const r = MIN_RADIUS + Math.random() * (MAX_RADIUS - MIN_RADIUS);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos((Math.random() * 2) - 1);

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }

    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const starsMat = new THREE.PointsMaterial({
      size: 2.5,
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true,
      fog: false
    });
    const stars = new THREE.Points(starsGeo, starsMat);
    stars.userData.isStarfield = true;
    group.add(stars);

    const ambient = new THREE.AmbientLight(0x101525, 0.8);
    this.scene.add(ambient);
    this.lights.push(ambient);

    this.scene.add(group);
    this.currentRoomGroup = group;

    // Remove background walls, fog
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = null;

    // Invisible trigger volume for falling off
    const triggerGeo = new THREE.PlaneGeometry(100, 100);
    const triggerMat = new THREE.MeshBasicMaterial({ visible: false });
    const trigger = new THREE.Mesh(triggerGeo, triggerMat);
    trigger.rotation.x = -Math.PI / 2;
    trigger.position.y = -2; // slightly below island
    group.add(trigger);
    
    // We add this to doorTriggers so the main loop can detect it
    this.doorTriggers.push({ mesh: trigger, doorIndex: 100 });

    return {
      colliders: [], // No colliders, player can walk off
      doorTriggers: this.doorTriggers,
      interactables: []
    };
  }
}
