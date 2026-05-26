/**
 * InteractionManager.js — Handles raycasting for NPC/object interaction
 * and the 'E' key input for engaging/disengaging dialogue.
 */

import * as THREE from 'three';

export class InteractionManager {
  constructor(camera, uiManager) {
    this.camera = camera;
    this.uiManager = uiManager;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 4.0; // Interaction range

    this.interactables = []; // { mesh, data, type: 'npc' | 'target' }
    this.currentTarget = null; // Currently hovered interactable

    this.isInteracting = false; // Whether dialogue is open

    // Callbacks
    this.onTargetFound = null; // Called when player interacts with the target object

    this._bindKeys();
  }

  _bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyE') return;

      if (this.isInteracting) {
        // Close dialogue
        this.isInteracting = false;
        this.uiManager.closeDialogue();
        return;
      }

      if (this.currentTarget) {
        if (this.currentTarget.type === 'npc') {
          this.isInteracting = true;
          this.uiManager.openDialogue(this.currentTarget.data);
        } else if (this.currentTarget.type === 'target') {
          // Player found the target!
          if (this.onTargetFound) this.onTargetFound();
        } else if (this.currentTarget.type === 'cursed_target') {
          // Player interacted with the cursed orb
          if (this.onCursedTargetFound) this.onCursedTargetFound();
        } else if (this.currentTarget.type === 'persistence_target') {
          // Player interacted with the persistence sphere
          if (this.onPersistenceTargetFound) this.onPersistenceTargetFound();
        } else if (this.currentTarget.type === 'echo_target') {
          // Player interacted with the echo golden orb
          if (this.onEchoTargetFound) this.onEchoTargetFound();
        } else if (this.currentTarget.type === 'ladder') {
          if (this.onLadderInteract) this.onLadderInteract();
        }
      }
    });
  }

  setInteractables(list) {
    this.interactables = list;
  }

  clearInteractables() {
    this.interactables = [];
    this.currentTarget = null;
  }

  /**
   * Cast a ray from screen center and check for interactable hits.
   */
  update() {
    if (this.isInteracting) return;

    // Raycast from center of screen
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);

    const meshes = this.interactables.map((i) => i.mesh);
    const intersects = this.raycaster.intersectObjects(meshes, true);

    if (intersects.length > 0) {
      // Find which interactable this mesh belongs to
      const hitMesh = intersects[0].object;
      const found = this.interactables.find(
        (i) => i.mesh === hitMesh || (hitMesh.parent && i.mesh === hitMesh.parent)
      );

      if (found) {
        this.currentTarget = found;
        this.uiManager.showPrompt();
        return;
      }
    }

    this.currentTarget = null;
    this.uiManager.hidePrompt();
  }
}
