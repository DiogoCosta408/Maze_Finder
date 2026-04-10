/**
 * dialogue.js — NPC dialogue data and hint generation.
 *
 * Each sentinel has a name, occupation, and generates deductive
 * logic hints about where the target object is located.
 */

const SENTINEL_PROFILES = [
  {
    name: 'UNIT-7R',
    occupation: 'Decommissioned Patrol Drone',
  },
  {
    name: 'SILO',
    occupation: 'Ventilation Systems Overseer',
  },
  {
    name: 'CORR-08',
    occupation: 'Corridor Maintenance Entity',
  },
  {
    name: 'GROUT',
    occupation: 'Structural Integrity Monitor',
  },
  {
    name: 'FERRIS',
    occupation: 'Reactor Coolant Technician',
  },
  {
    name: 'BOLT-9',
    occupation: 'Emergency Lockdown Operator',
  },
];

const DOOR_LABELS = ['North', 'East', 'West'];

/**
 * Generate dialogue entries for each door's sentinel in a given room.
 *
 * @param {number} winningDoorIndex - The index (0=North,1=East,2=West) of the correct door (or -1 if target is in this room).
 * @param {boolean} targetInRoom - True if the target object is in the current room.
 * @param {number} cursedDoorIndex - The index of the cursed door if in Room 2 (or -1).
 * @returns {Array<{name: string, occupation: string, dialogue: string}>}
 */
export function generateDialogues(winningDoorIndex, targetInRoom, cursedDoorIndex = -1, persistenceDoorIndex = -1, echoDoorIndex = -1) {
  // Shuffle profiles to pick 3 random ones
  const shuffled = [...SENTINEL_PROFILES].sort(() => Math.random() - 0.5);
  const chosen = shuffled.slice(0, 3);

  if (targetInRoom) {
    // All sentinels tell the player the target is here
    return chosen.map((profile) => ({
      name: profile.name,
      occupation: profile.occupation,
      dialogue: 'The air hums differently here... The target is in this room. Look around carefully.',
    }));
  }

  const dialogues = [];

  for (let i = 0; i < 3; i++) {
    const profile = chosen[i];
    let dialogue;

    if (i === winningDoorIndex) {
      // This sentinel is next to the correct door — give a positive hint
      const positiveHints = [
        `I sense vibrations through the ${DOOR_LABELS[i]} passage. Something awaits beyond.`,
        `The ${DOOR_LABELS[i]} corridor... the signals are stronger there. Trust me.`,
        `My sensors detect faint thermal signatures through the ${DOOR_LABELS[i]} door.`,
        `If I could still walk, I'd go ${DOOR_LABELS[i]}. The readings are... promising.`,
      ];
      dialogue = positiveHints[Math.floor(Math.random() * positiveHints.length)];
    } else if (i === cursedDoorIndex) {
      // Cursed door horror dialogue
      const horrorHints = [
        `DO NOT open the ${DOOR_LABELS[i]} door! It's looking at us!`,
        `It is watching... through the ${DOOR_LABELS[i]} door... please, I beg you, turn back!`
      ];
      dialogue = horrorHints[Math.floor(Math.random() * horrorHints.length)];
    } else if (i === cursedDoorIndex && persistenceDoorIndex !== -1 && i === persistenceDoorIndex) {
      // Edge case: same door is both cursed and persistence — persistence wins visually
      const persistenceHints = [
        `You have walked the same path each time... I see persistence in your steps.`,
        `The blue light rewards those who do not waver.`,
      ];
      dialogue = persistenceHints[Math.floor(Math.random() * persistenceHints.length)];
    } else if (i === persistenceDoorIndex) {
      const persistenceHints = [
        `You have walked the same path each time... I see persistence in your steps.`,
        `The blue light rewards those who do not waver.`,
        `Consistency... an unusual trait down here. The ${DOOR_LABELS[i]} door remembers you.`,
      ];
      dialogue = persistenceHints[Math.floor(Math.random() * persistenceHints.length)];
    } else if (i === echoDoorIndex) {
      const echoHints = [
        `You\'ve walked every path... the ${DOOR_LABELS[i]} door glows for those who seek all answers.`,
        `North, East, West—you refused to choose just one. The golden light recognizes you.`,
        `An explorer\'s instinct... the ${DOOR_LABELS[i]} passage hums with familiar warmth.`,
      ];
      dialogue = echoHints[Math.floor(Math.random() * echoHints.length)];
    } else {
      // This sentinel is next to a wrong door — give a negative hint
      const wrongDoorLabel = DOOR_LABELS[i];
      const negativeHints = [
        `The ${wrongDoorLabel} path leads to nothing but empty halls and rust.`,
        `Don't go ${wrongDoorLabel}. I've scanned beyond — there's nothing for you.`,
        `The target is NOT through the ${wrongDoorLabel} door. I am certain of this.`,
        `${wrongDoorLabel}? No. Only decay waits in that direction.`,
        `My circuits may be failing, but I know the ${wrongDoorLabel} passage is a dead end.`,
      ];
      dialogue = negativeHints[Math.floor(Math.random() * negativeHints.length)];
    }

    dialogues.push({
      name: profile.name,
      occupation: profile.occupation,
      dialogue,
    });
  }

  return dialogues;
}

export { DOOR_LABELS };
