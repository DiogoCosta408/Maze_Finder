/**
 * GameManager.js — Core game state machine.
 *
 * States: 'start', 'playing', 'gameover', 'win'
 * Tracks door transitions, winning path, and coordinates with other managers.
 */

export class GameManager {
  constructor() {
    this.state = 'start'; // 'start' | 'playing' | 'gameover' | 'win'
    this.maxDoors = 3;
    this.doorCount = 0;

    // Winning path: an array of door indices (0=North,1=East,2=West)
    // Length determines how many rooms deep the target is (1-3).
    this.winningPath = [];
    this.currentDepth = 0;
    this.onWinningPath = true;
    this.cursedDoorIndex = -1;
  }

  /**
   * Generate a new winning path for a fresh run.
   * The target is placed 1–3 rooms deep.
   */
  generateWinningPath() {
    // Ensure depth is at least 2 so Room 2 always has doors to pick from.
    const depth = Math.floor(Math.random() * 2) + 2; // 2 or 3
    this.winningPath = [];
    for (let i = 0; i < depth; i++) {
      this.winningPath.push(Math.floor(Math.random() * 3)); // 0, 1, or 2
    }
    this.currentDepth = 0;
    this.doorCount = 0;
    this.onWinningPath = true;

    // The cursed door will appear in Room 3 (doorCount = 2) if the player is off path.
    // It can be any random door index.
    this.cursedDoorIndex = Math.floor(Math.random() * 3);
  }

  /**
   * Get which door leads to the target in the current room.
   * Returns -1 if the target is in the current room.
   */
  getWinningDoorIndex() {
    if (!this.onWinningPath) {
      return -1;
    }
    if (this.currentDepth >= this.winningPath.length) {
      return -1; // Target is in this room
    }
    return this.winningPath[this.currentDepth];
  }

  /**
   * Whether the target object should be in the current room.
   */
  isTargetInCurrentRoom() {
    return this.onWinningPath && (this.currentDepth >= this.winningPath.length);
  }

  /**
   * Register a door transition. Returns 'playing', 'gameover', or keeps going.
   * @param {number} doorIndex — which door the player walked through (0,1,2).
   */
  transitionDoor(doorIndex) {
    if (this.doorCount === 2 && !this.onWinningPath && doorIndex === this.cursedDoorIndex) {
      this.state = 'cursed';
      return 'cursed';
    }

    if (this.onWinningPath && doorIndex !== this.winningPath[this.currentDepth]) {
      this.onWinningPath = false;
    }

    this.doorCount++;
    this.currentDepth++;
    return this.doorCount > this.maxDoors ? 'gameover' : 'playing';
  }

  /**
   * Reset everything for a new run.
   */
  reset() {
    this.doorCount = 0;
    this.currentDepth = 0;
    this.winningPath = [];
    this.state = 'playing';
    this.onWinningPath = true;
    this.cursedDoorIndex = -1;
    this.generateWinningPath();
  }

  setState(state) {
    this.state = state;
  }
}
