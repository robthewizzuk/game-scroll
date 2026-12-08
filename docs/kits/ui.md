# gs.ui

Flexbox layout and input for menus, with no look of its own.

`gs.ui` (lazy: `UI` flexbox layout and input with no look; you draw it. `Keyboard`, an on-screen keyboard, is ready at once).

What to know about the keyboard:

- It types on release, so a finger can slide to the right key before letting go; backspace is the one key that acts on the press (and repeats while held).
- Pass it every touch and check what it returns: `down()` is true when the touch landed on the keyboard, so your game can ignore it.
- After a turn or a fold, call `layout(x, y, w, h)` with its new box; `Keyboard.height(w, suggest)` gives keys a little taller than wide.
- Suggestions are yours to give (`suggest: text => words`, up to three): `gs.models.generate.choices()` or a word list. A tap on one replaces the word being typed.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`UIPart`), where every option and field is described.

- `UI: new (w: number, h: number, tree?: Loose) => On<UINode> & { root: UINode | null; w: number; h: number; readonly focusable: UINode[]; readonly focused: UINode | null…` Flexbox layout (Yoga) and input with no look: your game draws every box.
- `wrap(c: CanvasRenderingContext2D, text: string, width: number): string[]` Splits text into lines that fit width (with c's current font).
- `Keyboard: KeyboardClass` An on-screen keyboard for typing in a game (a name, a word, a prompt for gs.models.generate), in game units, with no look unless you want draw()'s: letters, a page of numbers and marks, shift (twice: caps lock),…
  - `new (o?: { x?: number; y?: number; w?: number; h?: number; text?: string; max?: number; enter?: string; suggest?: ((text: string) => string[]) | null; onEnter?: ((text…` x, y, w, h: its box in game units; text: typed already; max: the most letters (80); enter: the enter key's label ('Go'); suggest: text => up to three words to offer (a strip a sixth of its height); onEnter: called…
  - `height(w: number, suggest?: boolean): number` Its height for a width: keys a little taller than wide (and the strip, with suggest).

## From the maker kit

From [What `gs` has, and what it doesn't](../maker-kit.md#what-gs-has-and-what-it-doesnt):

**Big parts load when first used.** Physics, 3D physics, 3D path finding, 3D extras, face tracking, Tone.js, the
dictionary (`gs.words`) and the UI layout engine (`gs.ui`) are a
few MB, so the app loads them the first time a game needs them. Create those things in `make()` or
`reset()`: if the library isn't in yet, the app shows "Loading…" on the card and makes your game
again once it is. Don't create them later (in `update()` or a tap), or the game will stop with an error.

From [Worlds, craft, soft things, cards and menus](../maker-kit.md#worlds-craft-soft-things-cards-and-menus):

**Menus and HUDs with no look** (`gs.ui`, Yoga flexbox; loads on first use): describe boxes (`dir`, `gap`,
`pad`, `grow`, `justify`, `align`, `w`/`h` in units or `'%'`, `scroll: 'y'` lists, `at` for overlays)
and `UI(W, H, tree)` works out where each goes. It handles taps, holds, drags, scrolling with
momentum, and moving focus with arrows or a controller (`key()`), and sends `tap`, `hold`, `drag`
and `back` events. `ui.each((node, box) => ...)` hands you every visible box with its state
(`pressed`, `focused`, `press` for a bounce, your own `data`) and you paint it however your game
looks. `wrap(c, text, width)` splits text into lines.

**An on-screen keyboard** (`gs.ui.Keyboard`, ready at once): for a game where the player types a name, a word or a
prompt for `gs.models.generate`. Give it a box in game units (`Keyboard.height(w)` is a good height for a width) and
pass it your touches; it says which key a finger is on (the nearest one in its row when a fat finger lands between
keys), types on release, repeats backspace while held, shifts once (twice: caps lock), has a page of numbers and
marks, takes a real keyboard's keys from `key()`, and can offer up to three words over the keys
(`suggest: text => words`). `next()` hands you each line entered once. `draw(c, { key, text, accent... })` paints it
plainly in your colours, or `each(k => ...)` hands you every key to paint your own way.

```js
const { Keyboard } = gs.ui;
reset() { kb = new Keyboard({ x: 0, y: H - 190, w: W, h: 190, enter: 'Make' }); }
update(dt) { kb.update(dt); const said = kb.next(); if (said) make(said); }
draw(c) { kb.draw(c, { key: '#3a3f4a', text: '#fff' }); }
down(x, y, id) { kb.down(x, y, id); } move(x, y, p, id) { kb.move(x, y, id); } up(x, y, id) { kb.up(x, y, id); } key(k, d) { kb.key(k, d); }
```

## In real games

1 game uses it (`node scripts/examples.mjs gs.ui` lists them). The shortest:

`src/games/forge.js` (Forge, ground, 793 lines):

```js
const { generate, fits, bring, material, materials, prop, tree: plant } = gs.models;
const { Keyboard } = gs.ui;
// …
  let shelf = (saved.shelf || []).slice(0, 24), best = saved.best || 0;
  const kb = new Keyboard({ enter: 'Forge', max: 60, suggest: text => suggest(text) });
// …
    const land = W > H * .9;
    const kw = land ? Math.min(W * .5, 420) : W, kh = Math.min(Keyboard.height(kw, true), H * (land ? .62 : .4));
    layout.land = land; kb.layout(W - kw, H - kh, kw, kh);
// …
      .catch(() => { if (mine === timer && state === 'forge') { ember.visible = false; say('The forge fizzled. Try other words!'); sounds.deny(); go('
    kb.clear();
// …
      if (sets.tent.userData.tent) { sets.tent.userData.tent.position.set(0, 0, 0); sets.tent.userData.tent.rotation.set(0, 0, 0); }
      kb.clear(); feel.clear(); ready.reset(); fx.clear();
// …
    update(dt) {
      feel.update(dt); kb.update(dt);
// …
      t += dt; st += dt; time -= dt; msgT -= dt;
      const typed = kb.next(); if (typed) queued = typed;   // (entered while the forge is busy: made when it is free)
```
