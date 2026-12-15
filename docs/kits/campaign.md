# gs.campaign

A campaign of levels with progress.

`gs.campaign.Campaign`

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`CampaignPart`), where every option and field is described.

- `Campaign: new (chapters: { id: string; name?: string; needs?: { stars?: number; done?: string }; missions: CampaignMission[]; [k: string]: Loose }[], o?: { extras?: Re…`

## From the maker kit

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**Campaigns** (`gs.campaign`): `Campaign(chapters, { extras }).attach(api)` keeps which missions are
open (in order, or by stars), up to three stars each (score targets or named challenges), best
scores, collectibles and extras that unlock at a star count, saved compactly with `api.save()`.

## In real games

1 game uses it (`node scripts/examples.mjs gs.campaign` lists them). The shortest:

`src/games/long-shadow.js` (Long Shadow, village, 4851 lines):

```js
const { Zipline } = gs.gadgets;
const { Campaign } = gs.campaign;
// …
  const fx = new Juice();
  const camp = new Campaign(CHAPTERS).attach(api);
  const chapterFor = saved => saved?.retry && camp.open(saved.retry) ? saved.retry : (camp.next() || camp.missions[0]).id;
// …
    haptic('success'); sounds.click?.();
    camp.collect(mid, index); score += 85; api.score(score);
// …
      const p = WD.letterSpots[id]?.[i];
      l.visible = !!p && !camp.picked(id, i);
// …
      if (letterT[i] > .8) {
        letterT[i] = 0; l.visible = false; camp.collect(mid, i); score += 150; api.score(score);
        found = { n: camp.collected(mid), t: 0 }; haptic('success');
// …
      score += 500 + st.filter(Boolean).length * 250; api.score(score);
      camp.finish(mid, { stars: st, score });
```
