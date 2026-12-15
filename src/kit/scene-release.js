// Renderer-wide caches outlive the slide. Keep the renderer, the reusable
// shaders and any draws from other cards. End only this view's references.
import { PerspectiveCamera, Scene } from 'three';

// WebGLBindingStates is an ID-indexed table. Its vertex arrays keep the
// positions, colours and indices alive even after the geometry itself is
// collected. On leaving a scene release just these bindings. A neighbour
// or a different outfit may be drawing the very same attribute buffers.
function releaseVertexArrays(view, quad, live) {
  // In r187 WebGLGeometries registers the same handler on every geometry
  // the renderer has seen, including its own fullscreen triangle. Taking
  // that intersection lets us release the VAO without firing the game's
  // dispose handlers, invalidating a skin pool or counting an undrawn mesh.
  const callbacks = quad?._mesh?.geometry?._listeners?.dispose;
  if (!callbacks?.length) return;
  const seen = new Set();
  for (const v of live) if (v !== view && v._drawR === view._drawR) {
    v.scene.traverse(o => { if (o.geometry) seen.add(o.geometry); });
  }
  view.scene.traverse(o => {
    const g = o.geometry;
    if (!g?.isBufferGeometry || seen.has(g)) return;
    seen.add(g);
    for (const off of callbacks) if (g.hasEventListener('dispose', off)) {
      const { attributes, index } = g;
      g.attributes = {}; g.index = null;
      try { off.call(g, { type: 'dispose', target: g }); }
      finally { g.attributes = attributes; g.index = index; }
    }
  });
}

// WebGL. EffectComposer may resize a disabled pass before the next view
// sets it up, and GTAO/SSR setSize reads the camera projection.
export function detachPasses(view, p, composer, live = []) {
  const see = p.sgsr2?.seePass;
  for (const pass of [p.render, p.ao, p.arRender, p.ssr, see]) {
    if (!pass || pass.scene !== view.scene) continue;
    pass.scene = p.emptyScene ||= new Scene();
    pass.camera = p.emptyCamera ||= new PerspectiveCamera();
    if (pass === p.ao && pass._visibilityCache) pass._visibilityCache.length = 0;
    if (pass === p.ssr) pass.selects = [];
    if (pass === see) { see.list.length = see.lights.length = see.whole.length = 0; }
  }
  if (p.dof?.view === view) p.dof.view = p.dof.af = null;
  if (p.final?.eyeView === view) p.final.eyeView = null;
  p.occ?.forget(view.occAuto);
  // WebGLShaderCache keys custom shaders by material. The sky material
  // carries a back-reference to its view, including when it drew the
  // environment. It can be compiled again on reuse.
  if (view._drawR?.isWebGLRenderer) {
    view._sky?.mat?.dispose();
    releaseVertexArrays(view, p.final?.quad, live);
  }
  if (p.sgsr2?.f?.view === view) p.sgsr2.f.view = null;
  if (composer && composer.passes === view._passes) composer.passes = [];
}

// Three r187 retains render objects for the renderer's entire life. Each
// points back to a scene even when the mesh is no longer attached. Its
// dispose method drops the draw and unhooks its listeners, without
// disposing shared geometry, material or the renderer itself.
export function releaseScene(view, r, modelRefs = []) {
  const objects = r?._objects?._renderObjects;
  if (!objects) return;
  const epoch = view._shaderEpoch;
  const paint = view._groundPaint?.scene;
  const drop = () => {
    if (r._isDeviceLost || !view._retiring || view._shaderEpoch !== epoch) return;
    const sky = view._sky;
    const ours = s => s === view.scene || (paint && s === paint) || (s && s === sky?.envScene);
    sky?.gpu?.dispose();
    const inScene = mesh => {
      for (let o = mesh; o; o = o.parent) if (ours(o)) return true;
      return false;
    };
    // The last frame can sit idle for dozens of 2D games. A single camera
    // or mesh keeps every sibling and the game's entire scene attached.
    const frame = r._nodes?.nodeFrame;
    for (const n of modelRefs) if (inScene(n?.object3d)) n.object3d = null;
    const liveQuads = new Set(), liveShaders = new Set(), liveBindings = new Set(), nodes = r._nodes;
    for (const ro of objects) {
      if (ours(ro.scene)) ro.dispose();
      else {
        if (ro.scene?.isQuadMesh) liveQuads.add(ro.scene);
        if (nodes?.has?.(ro)) liveShaders.add(nodes.get(ro).nodeBuilderState);
        if (ro._bindings) for (const group of ro._bindings) liveBindings.add(group);
      }
    }
    // A mesh can change material mid-build. In r187 a builder that
    // finishes after its RenderObject was deleted can put that entry
    // back in the cache with usedTimes=1. Evict only unreferenced
    // shaders whose lights or passes still point to the outgoing scene.
    const attached = n => ours(n.gsScene) || ours(n.scene) || inScene(n.light);
    for (const [key, state] of nodes?.nodeBuilderCache || []) {
      if (!liveShaders.has(state) && (state.updateBeforeNodes?.some(attached) || state.updateNodes?.some(attached))) nodes.nodeBuilderCache.delete(key);
    }
    // A disposed screen pass no longer has a RenderObject, but its last
    // draw list points back through the shader to this view's scene. The
    // default ten-frame eviction may never run in a feed of 2D games.
    const stale = s => ours(s) || (s?.isQuadMesh && !liveQuads.has(s));
    const lists = r._renderLists?._activeLists;
    if (lists) for (const list of lists) if (stale(list.scene)) {
      list.clear();
      lists.delete(list);
    }
    if (frame && stale(frame.scene)) frame.scene = frame.camera = frame.object = frame.material = null;
    for (const ctx of Object.values(r._renderContexts?._renderContexts || {})) {
      if (ctx.camera === view.cam || ours(ctx.camera?.parent)) ctx.camera = null;
      // getBindings() caches a shared light group before getForRender()
      // allocates its buffers. If the draw vanished in between, no buffer
      // was allocated and there will never be a last-user notification.
      const B = r._bindings, groups = B?._sharedBindGroups?.get(ctx);
      if (groups) for (const [key, group] of groups) {
        if (!liveBindings.has(group) && (!B.has(group) || B.get(group).usedTimes == null)) groups.delete(key);
      }
    }
  };
  // The renderer can be halfway through creating bindings for a queued
  // mesh. The next draw of a reused view cancels a pending retirement.
  if (r.gsBuilding && r.gsCompiling) r.gsCompiling.then(drop, drop);
  else drop();
}
