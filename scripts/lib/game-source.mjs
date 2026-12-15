// Build tools only. Use the bundler's parser so the catalogue, dev feed, PR sample and examples
// all see the same imports and names. Never execute a game to discover what it might call.
import { parseSync } from 'rolldown/utils';
import { API_FEATURES, GAME_MODULES, LOCATION_LEVELS, sensorsOf } from '../../src/game-modules.js';

// Features that predate @api. New methods must be registered in API_FEATURES, otherwise older
// readers have no way to skip a game which needs them.
const BASE_API = new Set(['score', 'over', 'win', 'has', 'away', 'scoreArea', 'brains']);
const isFunction = n => n && ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(n.type);
const isKit = path => /^gs\.[\w$]+$/.test(path);
const boundary = path => path === 'gs' || path === 'api' || isKit(path);
const block = new Set(['BlockStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchStatement', 'CatchClause', 'ClassExpression', 'StaticBlock']);

// Identify the same binding even in a closure above its declaration. Aliases are followed only
// when their source is unambiguous. A game may index a palette, array, instance etc. freely.
export function inspectGame(src, file = 'game.js') {
  const starts = [0];
  for (let i = 0; (i = src.indexOf('\n', i)) !== -1;) starts.push(++i);
  function lineAt(offset) {
    let lo = 0, hi = starts.length;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid; }
    return lo + 1;
  }
  function fail(n, why) {
    const line = lineAt(n?.start || 0);
    throw Object.assign(new SyntaxError(file + ':' + line + ': ' + why), { line, why });
  }
  const { program, errors } = parseSync(file, src, { sourceType: 'module', showSemanticErrors: true });
  if (errors.length) fail(errors[0].labels[0], errors[0].message);

  const root = Object.create(null), scopes = new WeakMap(), parents = new WeakMap();
  const imports = [], members = [], calls = [], assignments = [], patterns = [], refs = [];
  const argsOwner = Symbol('arguments'), passedApi = new Set();
  let definition;
  // One record per lexical binding. A destructuring pattern contributes the property names
  // along the way, so e.g. { art: { item: draw } } records both art and art.item.
  function bind(id, scope, source, properties = [], assign = false) {
    if (!id) return;
    if (id.type === 'Identifier') {
      if (!assign && !Object.hasOwn(scope, id.name)) scope[id.name] = {};
      const b = scope[id.name];
      if (b && source) {
        if (b.source && b.source !== source) {
          if (source.type === 'GameApi') fail(id, 'an api parameter changes value, use a separate local name');
          b.reassigned = true;
        }
        else Object.assign(b, { source, properties });
      }
    } else if (id.type === 'AssignmentPattern') bind(id.left, scope, source, properties, assign);
    else if (id.type === 'RestElement') bind(id.argument, scope, null);
    else if (id.type === 'ArrayPattern') for (const el of id.elements) bind(el, scope, null);
    else if (id.type === 'ObjectPattern') for (const p of id.properties) bind(p.value || p, scope, source, [...properties, p], assign);
    if (source && !properties.length && (id.type === 'ObjectPattern' || id.type === 'ArrayPattern')) patterns.push({ id, source });
  }
  function walk(n, scope, fnScope, parent) {
    if (['Identifier', 'MemberExpression', 'Property', 'ChainExpression'].includes(n.type)) parents.set(n, parent);
    if (n.type === 'ImportDeclaration') {
      imports.push(n.source.value);
      const [spec] = n.specifiers;
      if (!GAME_MODULES.some(mod => n.source.value === '../' + mod) ||
          n.specifiers.length !== 1 || spec.type !== 'ImportDefaultSpecifier' || spec.local.name !== 'gs')
        fail(n, "games can only import gs from '../gamescroll.js'");
      root.gs = { path: 'gs' };
    }
    if (n.type === 'ImportExpression') fail(n, 'loads code: dynamic import');
    if (n.type === 'ExportAllDeclaration' || (n.type === 'ExportNamedDeclaration' && n.source))
      fail(n, 'games cannot re-export other modules');
    if (n.type === 'ExportDefaultDeclaration') definition = n.declaration;
    if (n.type === 'ExportNamedDeclaration') {
      for (const spec of n.specifiers) if ((spec.exported.name ?? spec.exported.value) === 'default') definition = spec.local;
    }
    if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') bind(n.id, scope, n);
    if (isFunction(n)) {
      scope = fnScope = Object.create(scope);
      if (n.type !== 'ArrowFunctionExpression') scope[argsOwner] = n;
      if (n.type === 'FunctionExpression') bind(n.id, scope, n);
      for (const param of n.params) bind(param, scope, null);
      scopes.set(n, scope);
    } else if (block.has(n.type)) {
      scope = Object.create(scope);
      if (n.type === 'CatchClause') bind(n.param, scope, null);
      if (n.type === 'ClassExpression') bind(n.id, scope, n);
    }
    if (n.type === 'VariableDeclarator') bind(n.id, parent.kind === 'var' ? fnScope : scope, n.init);
    if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') assignments.push({ n, scope });
    if (n.type === 'Identifier') {
      scopes.set(n, scope);
      refs.push(n);
    }
    if (n.type === 'MemberExpression') members.push(n);
    if (n.type === 'CallExpression' || n.type === 'NewExpression') calls.push(n);
    for (const key in n) {
      // Static property names are labels. Their identifiers cannot reference a
      // binding. Shorthand properties still visit their value, and [keys] run.
      if (!n.computed && (key === 'property' && n.type === 'MemberExpression' || key === 'key' && n.type === 'Property')) continue;
      const item = n[key];
      if (Array.isArray(item)) { for (const child of item) if (child?.type) walk(child, scope, fnScope, n); }
      else if (item?.type) walk(item, scope, fnScope, n);
    }
  }
  walk(program, root, root);
  const binding = n => scopes.get(n)?.[n.name];
  for (const { n, scope } of assignments) bind(n.left || n.argument, scope, n.operator === '=' ? n.right : n, [], true);

  function value(n) {
    const seen = new Set();
    while (n?.type === 'Identifier' && !seen.has(n)) {
      seen.add(n);
      const b = binding(n);
      if (!b?.source || b.reassigned || b.properties.length) break;
      n = b.source;
    }
    return n;
  }
  function str(n) {
    const v = value(n);
    if (v?.type === 'Literal' && typeof v.value === 'string') return v.value;
    if (v?.type === 'TemplateLiteral' && !v.expressions.length) return v.quasis[0].value.cooked;
  }
  const keyOf = n => {
    const k = n.property || n.key;
    return !n.computed && k?.type === 'Identifier' ? k.name : str(k);
  };
  const def = value(definition);
  const field = key => def?.properties?.findLast(p => keyOf(p) === key);
  const method = field('make'), maker = value(method?.value || (!definition && root.make?.source));
  if (definition) {
    // The API belongs to the function that survives all property writes.
    // A getter or a later spread can substitute an entirely different maker.
    if (method?.kind !== 'init' || !isFunction(maker))
      fail(method || definition, 'export a game definition with a statically named make function');
    for (const prop of def.properties.slice(def.properties.indexOf(method) + 1))
      if (prop.type === 'SpreadElement' || prop.computed && keyOf(prop) === undefined)
        fail(prop, 'put make after spreads and computed keys so the game maker is unambiguous');
    for (const { n } of assignments) {
      const target = n.left || n.argument;
      if (target.type === 'MemberExpression' && value(target.object) === def && [undefined, 'make'].includes(keyOf(target)))
        fail(target, 'define make in the exported game object instead of replacing it later');
    }
  }
  const api = { type: 'GameApi' };
  function receive(fn, param) {
    if (param?.type === 'RestElement') fail(param, 'pass api to a named parameter');
    passedApi.add(fn);
    bind(param, scopes.get(fn), api);
  }
  if (isFunction(maker)) receive(maker, maker.params[0]);
  // Small code samples used by tools can omit the import and game definition.
  if (!definition) { root.gs ??= { path: 'gs' }; root.api ??= { path: 'api' }; }

  function child(path, n) {
    if (!path) return;
    const key = keyOf(n);
    if (!key || !/^[\w$]+$/.test(key)) {
      if (boundary(path)) fail(n, 'use a fixed property name on ' + path + ' so the app knows which features to load');
      return;
    }
    return path + '.' + key;
  }
  let forwarding = true;
  function pathOf(n) {
    if (!n) return;
    if (n === api) return 'api';
    if (n.type === 'Identifier') {
      const b = binding(n);
      if (!b) return;
      if (b.source && !('path' in b)) {
        b.path = undefined;  // a cyclic reference has no known origin
        b.path = b.properties.reduce(child, pathOf(b.source));
        if (!b.path && forwarding) delete b.path;  // a wrapper may receive api in the next pass
        if (b.reassigned && boundary(b.path)) fail(n, 'a ' + b.path + ' alias changes value, use a separate constant for each kit or api');
      }
      return b.path;
    }
    if (n.type === 'ChainExpression' || n.type === 'AwaitExpression') return pathOf(n.expression || n.argument);
    if (n.type === 'MemberExpression') return child(pathOf(n.object), n);
    if (n.type === 'CallExpression' || n.type === 'NewExpression') {
      const origin = pathOf(n.callee);
      if (origin) return origin + (n.type === 'NewExpression' ? '#' : '()');
    }
  }

  // A game can forward api to helpers (make: api => start(api, level)). Follow direct
  // calls in any declaration order. Each argument is bound at most once, including cycles.
  const pending = new Map();
  for (const call of calls) {
    const fn = value(call.callee);
    if (!isFunction(fn)) continue;
    let spread = false;
    call.arguments.forEach((arg, i) => {
      const last = fn.params.at(-1);
      if (arg.type === 'SpreadElement') spread = true;
      if (arg.type === 'Identifier') pending.set(arg, { fn, spread, param: fn.params[i] || (last?.type === 'RestElement' ? last : null) });
    });
  }
  let changed;
  do {
    changed = false;
    for (const [arg, { fn, spread, param }] of pending) if (pathOf(arg) === 'api') {
      if (spread) fail(arg, 'pass api before any spread arguments to fix its parameter position');
      receive(fn, param);
      pending.delete(arg);
      changed = true;
    }
  } while (changed);
  forwarding = false;

  // Don't advertise only a namespace if the methods used would depend on a runtime choice.
  // Passing the api to gs itself is supported (Brain, Campaign, Table...).
  function checkUse(n, path) {
    if (!boundary(path)) return;
    const p = parents.get(n);
    if (p.type === 'VariableDeclarator' || p.type === 'MemberExpression' && p.object === n) return;
    if (p.type === 'AssignmentExpression' && p.operator === '=' &&
        ['Identifier', 'ObjectPattern'].includes(p.left.type) && !binding(p.left)?.reassigned) return;
    if (p.type === 'CallExpression' || p.type === 'NewExpression') {
      if (p.callee === n || path === 'api' && (isFunction(value(p.callee)) || pathOf(p.callee)?.startsWith('gs.'))) return;
    }
    if (p.type === 'ExpressionStatement' || p.type === 'UnaryExpression' || p.type === 'BinaryExpression' || p.test === n) return;
    fail(n, 'use named properties of ' + path + ' directly or through a fixed local alias');
  }
  for (const n of refs) {
    const p = parents.get(n);
    if (p.type === 'MemberExpression' && p.property === n && !p.computed ||
        p.type === 'Property' && (p.key === n && !p.computed || parents.get(p).type === 'ObjectPattern') ||
        p.type === 'ImportDefaultSpecifier' || isFunction(p) && p.body !== n || p.type === 'AssignmentPattern' && p.left === n) continue;
    if (n.name === 'require') fail(n, 'require() (use import from the kit)');
    if (n.name === 'arguments' && passedApi.has(scopes.get(n)?.[argsOwner]) &&
        !(p.type === 'MemberExpression' && p.object === n && keyOf(p) === 'length'))
      fail(n, 'read api through a named parameter instead of arguments');
    if (n.name === 'gs' && !binding(n)) fail(n, "import gs from '../gamescroll.js' before using it");
    checkUse(n, pathOf(n));
  }
  const required = new Set(), optional = new Set(), examples = [], seen = new Set();
  function record(path, n, fallback = false) {
    if (!path || !boundary(path.slice(0, path.lastIndexOf('.')))) return;
    if (path.startsWith('api.') && !fallback && !BASE_API.has(path.slice(4)) && !API_FEATURES.includes(path.slice(4)))
      fail(n, 'unknown ' + path + ': register a new required feature in API_FEATURES before shipping a game that needs it');
    // A lazy kit needs its getter made ready even when one of its methods has a fallback.
    if (fallback && !isKit(path)) {
      optional.add(path);
      if (path.startsWith('gs.')) required.add(path.slice(0, path.lastIndexOf('.')));
    } else required.add(path);
  }
  function example(path, n) {
    if (!path?.startsWith('gs.')) return;
    const line = lineAt(n.start), part = path.replaceAll('#', '');
    if (!seen.has(line + part)) { seen.add(line + part); examples.push({ part, line }); }
  }
  function pattern(id, path) {
    if (!boundary(path)) return;
    if (id.type !== 'ObjectPattern') fail(id, 'take named properties from ' + path);
    for (const p of id.properties) {
      if (p.type === 'RestElement') fail(p, 'name the properties you take from ' + path + ' instead of using ...rest');
      const next = child(path, p);
      record(next, p, p.value.type === 'AssignmentPattern');
      example(next, p);
      const nested = p.value.left || p.value;
      if (nested.type === 'ObjectPattern' || nested.type === 'ArrayPattern') pattern(nested, next);
    }
  }
  for (const { id, source } of patterns) pattern(id, pathOf(source));
  let input = false, calibrating = false;
  for (const n of members) {
    const p = parents.get(n), path = pathOf(n);
    const call = p.type === 'CallExpression' && p.callee === n;
    if (keyOf(n) === 'input' && call) input = true;
    if (keyOf(n) === 'calibrating') calibrating = true;
    checkUse(n, path);
    // gs.hd.HD.tier needs hd.HD. Instance members and deeper properties are for examples only.
    const inner = p.type === 'MemberExpression' && p.object === n;
    if (inner && isKit(path)) continue;
    const outer = p.type === 'ChainExpression' ? parents.get(p) : p;
    const fallback = (call && p.optional) || (outer?.type === 'LogicalExpression' && outer.left === (outer === p ? n : p) && ['??', '||'].includes(outer.operator));
    record(path, n, fallback);
    if (!inner && (call || !/[#(]/.test(path))) example(path, n);
  }
  for (const c of calls) if (c.callee.type === 'Identifier') example(pathOf(c.callee), c.callee);
  const all = [...required, ...optional];
  const location = field('location'), level = str(location?.value);
  const needsLocation = all.includes('api.location') || all.includes('api.watchLocation');
  if (location && !LOCATION_LEVELS.includes(level)) fail(location, 'location must be one of ' + LOCATION_LEVELS.join(', '));
  if (needsLocation && !level) fail(definition, "add location: 'coarse' (or 'precise') to the game definition");
  if (all.includes('gs.ar.ARView') && !(input && calibrating))
    fail(definition, 'AR games must skip update() while v.calibrating and send touches through v.input(...) first (docs/ar-3d.md)');
  const needs = {}, parts = paths => paths.filter(p => p.startsWith('gs.')).map(p => p.slice(3)).sort();
  const gs = parts([...required]), features = API_FEATURES.filter(f => required.has('api.' + f));
  if (gs.length) needs['gamescroll.js'] = gs;
  if (features.length) needs['@api'] = features;
  return {
    imports, needs, uses: sensorsOf(parts(all)), needsLocation, location: level, locationLine: location && lineAt(location.start),
    leaderboard: value(field('board')?.value)?.value === true
      ? { id: str(field('id')?.value), title: str(field('title')?.value) } : undefined,
    optional: [...optional].filter(p => !required.has(p)).sort(),
    examples: examples.sort((a, b) => a.line - b.line),
  };
}
