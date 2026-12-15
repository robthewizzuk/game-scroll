// Read-only preview of the same marked literal and route checks as the Studio editor.
import { readFileSync } from 'node:fs';
import { readRoom } from './lib/room-source.mjs';
import { previewRoom } from '../src/room-grid.js';

try {
  const file = new URL('../src/games/echo-loop.js', import.meta.url);
  const room = readRoom(readFileSync(file, 'utf8'));
  const route = previewRoom(room.rows, room);
  console.log('Echo Loop · Room 1\n' + room.rows.join('\n'));
  if (route.errors.length) throw Error(route.errors.join('\n'));
  console.log(`Echo to plate in ${route.plate.length - 1} steps. Door opens by ${route.wait.toFixed(2)} s.`);
  console.log(`Spawn to exit in ${route.exit.length - 1} steps. Allow ${route.time.toFixed(2)} s of the ${room.loopSecs} s loop.`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
