# Accessible controls and game text

A game keeps drawing on its canvas. A [`gs.ui.Hud`](kits/ui.md) gives the active card a set of named controls
in reading order. Players can use a keyboard or a screen reader to activate the same moves as a finger.
An optional status line speaks changes such as a new turn, a changed target or a hint. The HUD works
without constructing a Yoga layout. All messages, labels and actions stay in the game's one file.

## A choice with one action

Within `make(api)`, choose the language from a small message table and put the controls on the game.

```js
const hud = new gs.ui.Hud(api, { messages: {
  en: { next: 'Next level', stage: 'Level {n}' },
  es: { next: 'Nivel siguiente', stage: 'Nivel {n}' },
  ar: { next: 'المستوى التالي', stage: 'المستوى {n}' },
} });
let level = 1;
return {
  hud,
  reset() { level = 1; },
  update() {},
  draw(c) {
    const area = hud.safeBox(W, H);
    const box = { x: area.x, y: area.y, w: area.w, h: 52 };
    const name = hud.text('next');
    c.fillStyle = '#173453';
    c.fillRect(box.x, box.y, box.w, box.h);
    c.fillStyle = '#fff';
    hud.label(c, name, box, { size: 18, lines: 2 });
    hud.set([{ id: 'next', ...box, name, action() { level++; } }], hud.text('stage', { n: level }));
  },
  down(x, y) { return hud.hit(x, y); },
};
```

Use `set(regions, status)` whenever the available controls, their boxes or the status change. Pass an empty
list while an overlay covers the controls. You can also `add(region)` after `set`. A repeated id updates
the existing control without changing its order. A Yoga menu can use its visible boxes directly.
For a game with moving pieces, retain one id per piece and update its projected box as the camera moves.

- Give controls short action names. Use `value` for a count or the current contents of a slot.
  A pressable control defaults to `button`. A toggle can use `pressed` on a button, checkbox or switch.
  Set `disabled` during an unavailable action and check that the move is still legal in its callback.
- The array order determines Tab order. Enter or Space activates the focused control. Escape dismisses a
  menu or dialog before it can pause play. Opening a menu cancels held game inputs. If a round banner
  temporarily removes every button, keyboard focus stays in the HUD and resumes on the first enabled
  control unless the player has moved elsewhere. Touch goes to the canvas, including multi-finger gestures.
  `hud.hit(x, y)` activates the first matching box. For a projected or irregular hit, keep your usual
  picking code and share the action function.
- Only a playing card has an active mirror. Pausing, game over, leaving and dropping the card remove it.
  The status is a polite live region. Announce the current task and meaningful changes. For a countdown
  use milestones so players have time to hear the game.
- `hud.safeBox(w, h, pad)` reads `api.scoreArea()` and leaves the requested margin below the app's
  score badge. On pale backgrounds, provide contrast behind the white score. Read the box again when
  the card changes size.
- `hud.size(base, cap)` reads **Settings → Game text**. Players can choose 100%, 125%, 150% or 200%.
  Leave space for the larger labels and preserve usable touch targets as text grows. `hud.label`
  uses the current fill colour, wraps when given multiple lines and fits the label into its box.
  `hud.wrap(c, text, width)` returns lines in reading order and splits long words at grapheme boundaries
  where supported. `align: 'start'` uses the right edge for a right-to-left language.

## Local messages and compatibility

The phone's preferred languages are tried in order. An exact language tag takes precedence over a related
regional variant. The default fallback table is `en`. Override `locale`, `fallback`, `dir` or `scale`
in the constructor to check a layout. Missing messages fall back to the key. `hud.text(key, fields)`
substitutes named fields and formats numbers according to the selected locale. Plural forms use
`fields.count`, for example `{ one: '{count} stone', other: '{count} stones' }`.

For a streamed game that can keep working without the HUD, use `const { Hud = null } = gs.ui`
and check for the constructor in `make`. This tells the catalogue that the HUD is optional. Keep the
earlier touch route and a readable fallback label. A game that needs the HUD can use `new gs.ui.Hud`
directly. The host will only offer that game where the constructor is available.

[Word Ladder](../src/games/word-ladder.js) keeps the words and physical keyboard in English.
English, Spanish and Arabic instructions cover the current task, hint, undo and outcome. A short
landscape layout shows fewer previous words to leave more space for the current word and keyboard.
[Mancala](../src/games/mancala.js) announces the stores, active turn and stones in each pit,
including the count opposite. Pass the HUD to `new gs.tabletop.Table(api, { hud })` to scale the
player strip, status and chips. Call `hud.set` before `T.hud`, which appends the table's own chips.

## Checks

Run `node scripts/kit-test.mjs hud ui`. After a bundled build, run `node scripts/hud.cjs`
to inspect Chromium's accessibility tree and exercise Tab, Space, Enter, settings, touch, resizing,
pause, a complete ladder, a bonus turn and a card change. It checks controls at 200% text size,
rotates into landscape at 568 × 320 and tests a pixel game in a 320 × 180 split view.
Set `HUD_SHOTS` to an existing directory to save screenshots.
Add `--lifetime` to alternate between Word Ladder and a plain canvas for 50 card changes.
The test checks that all 800 controls release focus, actions and keyboard handlers.
Add `--webkit` to check roles, names and keyboard focus in Playwright’s desktop WebKit. On macOS
the check first tries two plain buttons to detect whether Option+Tab is needed to reach the next one.

On a device, use VoiceOver and TalkBack to listen to the status once, swipe through choices, activate a move,
turn the device and resume a paused game. Confirm that the other card has no reachable controls. Check
ordinary touch with assistive technology off as well as touch exploration with it on. The browser tests
cover the underlying controls and events. The native screen reader and device checks remain separate.
