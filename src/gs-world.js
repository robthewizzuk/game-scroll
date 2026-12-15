// World parts of gs. The loader waits for props and registers model reads here.
export * as fx3d from './kit/fx3d.js';
export * as camera from './kit/camera.js';
export * as nav3d from './kit/nav3d.js';
export * as characters from './kit/characters.js';
export * as reactions from './kit/reactions.js';
export * as level3d from './kit/level3d.js';
export * as sky from './kit/sky.js';
export * as poses from './kit/poses.js';
export * as destruction from './kit/destruction.js';
export * as structure from './kit/structure.js';
export * as props from './kit/props.js';
export * as outdoors from './kit/outdoors.js';
import { City, Metro, metroPlan, Gps, layout, groundAt, routeOn, roadOn, STYLES, FACADES, Traffic, People, Wanted, CRIMES, TACTICS, Interiors, roomPlan, roomKind, INSIDE_KINDS, Hijack, Ram } from './kit/city.js';
import { CLIMATES } from './kit/city-coast.js';
export const city = { City, Metro, metroPlan, Gps, layout, groundAt, routeOn, roadOn, STYLES, CLIMATES, FACADES, Traffic, People, Wanted, CRIMES, TACTICS, Interiors, roomPlan, roomKind, INSIDE_KINDS, Hijack, Ram };   // (the city kit's other exports are its own parts' and other kits')
export * as town3d from './kit/town3d.js';
export * as models from './kit/models.js';
export * as voxels from './kit/voxels.js';
export * as fluid from './kit/fluid.js';
export * as gas from './kit/gas.js';
export * as regions from './kit/regions.js';
export * as dungeon from './kit/dungeon3d.js';
export * as mounts from './kit/mounts.js';
