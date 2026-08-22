# Maze Finder

A simple 3D web-based procedural maze game made with Three.js.

## Overview

In `Maze Finder`, you are tasked with finding a target object inside a procedurally generated bunker. 
In each room, there are three doors leading further into the structure, and next to each door there's a Sentinel NPC. The NPCs will give you either positive hints on where to go, or negative hints (telling you the passage is a dead end/empty).

Follow the positive hints to eventually find the glowing green orb (the target) and survive. If you choose the wrong passage, you will be lost in the bunker off the right path, will no longer find any useful hints, and will eventually run out of rooms, resulting in a Game Over.

## Run Now

**[Run Maze Finder](https://diogocosta408.github.io/Maze_Finder/)**

## Controls

- `Click/Tap`: Play / Lock Cursor
- `W / A / S / D`: Move Forward, Left, Backward, and Right
- `Mouse`: Look around
- `Click pointer on NPC/Orb`: Read dialogue / Interact

## Technical Details

- Uses `three.js` for lightweight 320x240 retro-style 3D rendering.
- Procedural generation for bunker rooms.
- Procedural noise and rust texture generation.
- Logic systems in place for dynamically assigning tips and predicting object spawn depths based on user traversal.
