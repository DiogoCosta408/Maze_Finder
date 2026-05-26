/**
 * GameManager.js — Core game state machine.
 *
 * States: 'start', 'playing', 'gameover', 'win'
 * Tracks door transitions, winning path, and coordinates with other managers.
 */

export class GameManager {
  constructor() {
    this.state = 'start'; // 'start' | 'playing' | 'gameover' | 'win' | 'cursed' | 'persistence' | 'echo'
    this.maxDoors = 3;
    this.doorCount = 0;

    // Winning path: an array of door indices (0=North,1=East,2=West)
    // Length determines how many rooms deep the target is (1-3).
    this.winningPath = [];
    this.currentDepth = 0;
    this.onWinningPath = true;
    this.cursedDoorIndex = -1;

    // Persistence tracking: records every door the player picks
    this.doorHistory = [];

    // Echo door: appears when all 3 directions are used in Rooms 1-3
    this.echoDoorIndex = -1;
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

    // The cursed door will appear in Room 4 (doorCount = 3) if the player is off path.
    // It can be any random door index.
    this.cursedDoorIndex = Math.floor(Math.random() * 3);
    this.echoDoorIndex = Math.floor(Math.random() * 3);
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
    // If in the mirage room, leaving it triggers gameover (reboot)
    if (this.state === 'mirage') {
      return 'gameover';
    }

    // Twilight check: player ignores the target and goes North (0)
    // Takes the player to a transitional room with a hole in the floor.
    if (this.isTargetInCurrentRoom() && doorIndex === 0) {
      this.state = 'twilight_room';
      return 'twilight_room';
    }

    // If in twilight void (original tab), walking into white door (98) triggers scp_room
    if (this.state === 'twilight') {
      if (doorIndex === 98) {
        this.state = 'scp_room';
        // Reset the maze for the alternate dark dimension
        this.doorHistory = [];
        this.doorCount = 0;
        this.currentDepth = 0;
        this.onWinningPath = true;
        this.generateWinningPath();
        return 'scp_room';
      }
    }

    // Ladder check: player ignores the target and goes East (1)
    if (this.onWinningPath && this.currentDepth === this.winningPath.length && doorIndex === 1) {
      this.state = 'ladder_room';
      return 'ladder_room';
    }

    if (this.state === 'ladder_room') {
      // Used to trigger SCP here, but now triggered by white door in twilight.
      // Can fall through to regular door handling below if needed, though they shouldn't leave easily.
    }

    // Persistence check: if ALL previous doors were the same direction
    // and this 4th door is the persistence door, trigger the persistence event.
    if (this.doorCount === 3 && this.isPersistent() && doorIndex === this.doorHistory[0]) {
      this.state = 'persistence';
      return 'persistence';
    }

    // Echo check: if all 3 different directions were used in Rooms 1-3
    // and this 4th door is the echo door, trigger the echo event.
    if (this.doorCount === 3 && this.isEcho() && doorIndex === this.echoDoorIndex) {
      this.state = 'echo';
      return 'echo';
    }

    // Cursed check: if off winning path and picking the cursed door in room 4
    if (this.doorCount === 3 && !this.onWinningPath && doorIndex === this.cursedDoorIndex) {
      this.state = 'cursed';
      return 'cursed';
    }

    if (this.onWinningPath && doorIndex !== this.winningPath[this.currentDepth]) {
      this.onWinningPath = false;
    }

    this.doorHistory.push(doorIndex);
    this.doorCount++;
    this.currentDepth++;
    this.state = this.doorCount > this.maxDoors ? 'gameover' : 'playing';
    return this.state;
  }

  /**
   * Check if the player has been persistent — always picking the same direction.
   */
  isPersistent() {
    if (this.doorHistory.length < 3) return false;
    const first = this.doorHistory[0];
    return this.doorHistory.every(d => d === first);
  }

  /**
   * Check if the player has explored all 3 directions — the 'echo' condition.
   */
  isEcho() {
    if (this.doorHistory.length < 3) return false;
    const unique = new Set(this.doorHistory);
    return unique.size === 3;
  }

  /**
   * Get the persistence door index for room rendering.
   * Returns the consistent direction if player is persistent and in room 4, else -1.
   */
  getPersistenceDoorIndex() {
    if (this.doorCount === 3 && this.doorHistory.length === 3 && this.isPersistent()) {
      return this.doorHistory[0];
    }
    return -1;
  }

  /**
   * Get the echo door index for room rendering.
   * Returns the echo door if the player used all 3 directions and is in room 4, else -1.
   */
  getEchoDoorIndex() {
    if (this.doorCount === 3 && this.doorHistory.length === 3 && this.isEcho()) {
      return this.echoDoorIndex;
    }
    return -1;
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
    this.echoDoorIndex = -1;
    this.doorHistory = [];
    this.generateWinningPath();
  }

  setState(state) {
    this.state = state;
  }
}
