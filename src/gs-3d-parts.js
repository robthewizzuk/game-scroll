// Shared by the public getters, the build tests and the PR check that selects affected games.
// Keep the order stable for clients enumerating gs, independent of the loading strategy.
export const PARTS_3D = Object.freeze({
  toon: 'light', hd: 'view', ar: 'view', bricks: 'light', physics3d: 'view',
  fx3d: 'world', camera: 'world', nav3d: 'world', characters: 'world', level3d: 'world',
  sky: 'world', poses: 'world', destruction: 'world', props: 'world', outdoors: 'world',
  city: 'world', models: 'world', voxels: 'world', fluid: 'world', gas: 'world',
  tabletop: 'view', regions: 'world', dungeon: 'world', mounts: 'world', THREE: 'view',
});

// These parts combine two module namespaces before filtering app-only functions.
export const ALSO_3D = Object.freeze({ characters: 'reactions', destruction: 'structure', city: 'town3d' });
