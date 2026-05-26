/**
 * PlayerController.js — First-person controls using PointerLockControls.
 *
 * Handles WASD movement, mouse look, and simple raycast-based wall collisions.
 */

import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

export class PlayerController {
  constructor(camera, domElement) {
    this.camera = camera;
    this.controls = new PointerLockControls(camera, domElement);

    // Movement state
    this.moveForward = false;
    this.moveBackward = false;
    this.moveLeft = false;
    this.moveRight = false;
    this.velocity = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.speed = 20;
    this.friction = 8.0;

    // Collision
    this.collisionDistance = 0.6;
    this.colliders = []; // meshes to collide with

    // Player height
    this.camera.position.y = 1.6;

    // Movement enabled flag
    this.enabled = true;

    this._bindKeys();
  }

  _bindKeys() {
    document.addEventListener('keydown', (e) => {
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.moveForward = true; break;
        case 'KeyS': case 'ArrowDown': this.moveBackward = true; break;
        case 'KeyA': case 'ArrowLeft': this.moveLeft = true; break;
        case 'KeyD': case 'ArrowRight': this.moveRight = true; break;
      }
    });

    document.addEventListener('keyup', (e) => {
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.moveForward = false; break;
        case 'KeyS': case 'ArrowDown': this.moveBackward = false; break;
        case 'KeyA': case 'ArrowLeft': this.moveLeft = false; break;
        case 'KeyD': case 'ArrowRight': this.moveRight = false; break;
      }
    });
  }

  lock() {
    this.controls.lock();
  }

  get isLocked() {
    return this.controls.isLocked;
  }

  setColliders(meshes) {
    this.colliders = meshes;
  }

  /**
   * Check if moving in a direction would cause a collision.
   */
  _checkCollision(direction) {
    const raycaster = new THREE.Raycaster();
    const origin = this.camera.position.clone();
    // Cast from slightly lower to catch walls
    origin.y = 1.0;
    raycaster.set(origin, direction.clone().normalize());
    raycaster.far = this.collisionDistance;

    const intersects = raycaster.intersectObjects(this.colliders, false);
    return intersects.length > 0;
  }

  /**
   * Update position each frame.
   */
  update(delta) {
    if (!this.controls.isLocked || !this.enabled) return;

    // Decelerate
    this.velocity.x -= this.velocity.x * this.friction * delta;
    this.velocity.z -= this.velocity.z * this.friction * delta;

    // Determine desired direction
    this.direction.z = Number(this.moveForward) - Number(this.moveBackward);
    this.direction.x = Number(this.moveRight) - Number(this.moveLeft);
    this.direction.normalize();

    if (this.moveForward || this.moveBackward) {
      this.velocity.z -= this.direction.z * this.speed * delta;
    }
    if (this.moveLeft || this.moveRight) {
      this.velocity.x += this.direction.x * this.speed * delta;
    }

    // Calculate world-space movement
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();

    const right = new THREE.Vector3();
    right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    const moveVec = new THREE.Vector3();
    moveVec.addScaledVector(forward, -this.velocity.z * delta);
    moveVec.addScaledVector(right, this.velocity.x * delta);

    // Collision check — try each axis independently
    const moveX = new THREE.Vector3(moveVec.x, 0, 0);
    const moveZ = new THREE.Vector3(0, 0, moveVec.z);

    if (moveX.length() > 0.001 && !this._checkCollision(moveX.clone().normalize())) {
      this.camera.position.x += moveVec.x;
    }
    if (moveZ.length() > 0.001 && !this._checkCollision(moveZ.clone().normalize())) {
      this.camera.position.z += moveVec.z;
    }

    // Keep at fixed height
    this.camera.position.y = 1.6;
  }

  /**
   * Reset player position and look direction.
   */
  resetPosition(x = 0, z = 0, rotationY = 0) {
    this.camera.position.set(x, 1.6, z);
    this.camera.rotation.set(0, rotationY, 0, 'YXZ');
    this.velocity.set(0, 0, 0);
    // Reset movement keys
    this.moveForward = false;
    this.moveBackward = false;
    this.moveLeft = false;
    this.moveRight = false;
  }
}
