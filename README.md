# Tank Daily Boss Duel

**A new tank boss on Reddit every day. Before every round it shows you what it is about to fire. Beat it while spending fewer coins than everyone else.**

[Play on Reddit](https://www.reddit.com/r/tank_daily_boss_d_dev/comments/1yfxe44/tank_daily_boss_duel_8_sergeant_swamp/) · [Subreddit](https://www.reddit.com/r/tank_daily_boss_d_dev/) · [Devvit app](https://developers.reddit.com/apps/tank-daily-boss-duel) · [Source](https://github.com/Aditya-0037/tank-daily-boss-duel)

| The boss's warning | Pull back to aim | Your score |
| --- | --- | --- |
| ![Red dots show the first part of the boss's next shot](docs/media/warning.jpg) | ![Slingshot aiming with the angle and power readout](docs/media/aim.jpg) | ![Victory sheet with coins spent and the Bot Beater medal](docs/media/result.jpg) |

![The whole arena in landscape, with the boss's warning shot drawn in red](docs/media/landscape.jpg)

| ![Today's boss card in the Reddit feed](docs/media/card.jpg) | ![Aiming at Sergeant Swamp in landscape](docs/media/aim-wide.jpg) | ![A shell lands on the boss](docs/media/hit.jpg) |
| --- | --- | --- |

## How to play

1. **Read the warning.** At the start of every round the boss names its weapon and shows the first part of its path as red dots, drawn without wind. The windsock, trees and clouds tell you how the wind will bend it, and so does the wind itself: you hear it come from one side and gust across, louder and with a higher whistle in the ropes the harder it blows. Hold ◀ ▶ to drive out of the way before you shoot back. The tank pulls away, picks up speed and coasts to a stop when you let go. Fuel comes in cells of 12 units: the day's free fuel first, then 15 coins a cell.
2. **Pull back anywhere to aim, let go to fire.** While you pull, the camera pulls out to show both tanks. You can switch to a separate Fire button instead. On a laptop, drag with the mouse, fine-tune with the arrow keys, hold A or D to drive, pick a weapon with 1–6 and fire with Space.
3. **Spend as little as you can.** The day's free kit is used first. After that every shot is paid from a 1,000-coin war chest, and the Mega Bomb is never free. The leaderboard ranks wins by coins spent, then health left, then rounds.
4. **Play the arena.** A blast of 30 damage or more dazes the boss, so it skips its shot. Break the deck under it (the rope bridge, the mine trestle or the lake ice), sink it in a flooded crater or set off a BOOM barrel beside it.
5. **Retry as often as you like.** Your best run counts. Gold (**Bot Beater**) means you spent no more than our solver bot. Silver means you finished under par. Bronze means you won.
6. **Learn from the champion.** The next day, the briefing lets you watch the winning run at the top of yesterday's board, shot by shot.
7. **Keep the streak, fill the garage.** The daily login (worth more each day of a streak), three daily tasks and streak milestones at 7, 14 and every 30 days pay coins into your bank. Spend them in the garage on tanks (Shark Bite, Tiger, Royal Gold) or on a Streak Shield that carries your streak through a missed day. Cyber Hover is never sold: it comes with your first Bot Beater medal. Tanks are only looks, so the board stays fair. Bank coins can also be spent in a fight once the chest is empty, but they count towards your score.
8. **Share without spoilers.** The result goes into the post's comments:

```
Tank Daily Boss Duel #4 · Captain Crate
🎯💥  2 rounds · try 3
💰 410 coins · ❤️ 80 · 🥈 Under par
Top 12% today
```

**Play a Friend** opens a four-letter room code. Both players get the same arena, kit and chest, and take turns over Reddit's realtime channel.

## The week

The edition is pinned to each post, so everyone who opens a post fights the same boss, wind and crates. The weekday also picks one of three maps, each with its own ground, hazard, deck and landmarks:

- **Meadow:** a swamp pit under a rope bridge, a stone tower with a drawbridge, a windmill.
- **Dust Canyon:** low desert, a butte, a quicksand gorge under a mine trestle, and the boss up on a high mesa.
- **Frost Peaks:** a snowfield, a frozen lake whose ice slabs crack under you, and a mountain in the middle to lob over.

![Meadow, Dust Canyon and Frost Peaks](docs/media/maps.jpg)

| Day | Map | Boss | What changes |
| --- | --- | --- | --- |
| Mon | Meadow | Colonel Crumb | Stands still and fires low. A BOOM barrel sits right next to him. |
| Tue | Meadow | Sergeant Swamp | Digs the ground in front of you from the edge of the swamp, in the morning mist. |
| Wed | Meadow | Bridge Baron | Parks on the rope bridge. The free kit is only a shield. |
| Thu | Dust Canyon | Major Mortar | Lobs shells down from his mesa, aiming where you are about to move. |
| Fri | Dust Canyon | Captain Crate | Collects the repair and shield crates that land beside him on the mesa. Get there first. |
| Sat | Frost Peaks | General Gale | A storm over the mountain, the strongest wind, the shortest warning, and he reads the wind perfectly. |
| Sun | Frost Peaks | Admiral Anvil | A dusk showdown behind the mountain: Mega Bombs on his side and two BOOM barrels at his feet. |

## Sound

Everything you hear is built to tell you something about the fight, and each map sounds like its place.

- **Your engine follows your thumb.** A tap gives a short rev and a nudge; holding builds the revs into a roar while the track links clank faster and the ground crunches under them (dirt, sand or squeaky snow). Letting go brings the revs down, the brakes hiss and the hull settles. Each chassis has its own engine: an eight-cylinder for the light tanks, a deep twelve for Tiger and the heavy boss, a rough six on the mortar, a buzzy four on the wheeled scout, and a turbine whine with no tracks at all on Cyber Hover.
- **Wind you can hear.** It is louder on the side it comes from, gusts sweep across in the direction it blows, and it whistles in ropes and cables at a pitch that rises with its speed (an Aeolian tone, about 0.2 × speed ÷ thickness).
- **Decks under your wheels.** Each axle knocks as it rolls onto the next deck piece, and the deck answers: rope-bridge planks thunk and creak and sag under the tank, the mine trestle clacks tie by tie, and the lake ice knocks, sloshes and sometimes sings.
- **Every map's own life.** Meadow: skylarks, a blackbird, a far cuckoo, crickets, frogs and bubbling swamp gas, the windmill creaking, thunder on the misty swamp day. Dust Canyon: the canyon wren's falling whistle off the rock walls, a red-tailed hawk, cicadas in the heat, tumbleweeds, the trestle groaning and quicksand burping. Frost Peaks: lake ice singing its laser-like "pew" and booming, ravens, the chairlift clacking over its towers, cowbells in the valley at dusk and a distant avalanche. Each map also has its own echo: short over open meadow, hard slapback between canyon walls, late and dark off snowy slopes.
- **Every hit sounds like what it hit.** Cannons differ by round. Shells whistle lower as they fall. Explosions throw up clods, a sand shower, powder snow, pebbles or splinters by surface; water swallows things with a plunge, a muddy gloop in the swamp, a thick burp in quicksand or a tinkle of shards in the lake.
- **Music.** A battle score loops under the fight, muffled behind the briefing and the result, and dips under big blasts and the victory or defeat call.

## How it works

```mermaid
flowchart LR
    Post["Daily post<br/>(edition in postData)"] --> View
    subgraph View["Web view"]
        HUD["React HUD"] --> Engine["Game engine"]
        Engine --> Arena["three.js arena"]
    end
    View -- "your moves" --> Server
    subgraph Server["Devvit server"]
        Replay["Same engine replays the run"] --> Redis[("Redis: board, runs,<br/>banks, tasks, rooms")]
        Bot["Solver bot sets par"] --> Redis
    end
    Scheduler["Scheduler, 00:05 UTC"] --> Server
    Server -- "realtime: friend moves" --> View
```

- **One deterministic engine** (`src/engine`) runs in the browser and on the server. The simulation avoids `Math.sin`, `Math.cos` and `Math.random`. It uses series trigonometry, seeded noise and fixed-tick ballistics, so the same moves replay to the same result on any device.
- **The server never trusts a score.** The client sends its moves, and the server replays them against the edition before ranking the run. The moves of each player's best win are kept, and the champion's run is released for watching only after the day is over.
- **A solver bot** (`src/engine/bot.ts`) plays every edition with perfect wind reading. Its spend sets the day's par and the gold line. The tests use it to check that the free kit alone never wins and that every edition can be won within the chest.
- **Three maps, one engine.** Each map's ground (`src/engine/map.ts`: outline, water table, hard rock and breakable deck) is shared by physics and rendering, and its scenery lives in `src/render/sites`.
- **The arena** (`src/render`) has procedural textures and a terrain mesh that is reshaped in place when a shell lands, each crater a round pit. Foliage is instanced. Every weapon, the shield and a knockout have their own effects (`src/render/pyro.ts`), drawn as particles on the GPU, and a glow and shock-wave pass (`src/render/post.ts`) runs only while something glows. Quality steps down on its own if the frame rate drops. It loads as a separate chunk after the HUD.
- **Drawn and synthesised at load.** Textures are drawn at load time, and every sound effect and the ambience are synthesised live with WebAudio, so they follow the play. The only file is the music, fetched once the fight starts. The game ships at about 329 KB gzip, and the feed card at 3.5 KB.
- **The Devvit server** (`src/server`) keeps boards, runs, banks, tasks and friend rooms in Redis. A scheduler task posts each day's edition with the boss's taunt as a distinguished comment, and moderators also get a subreddit menu item to post it.

## Balance

Bosses were tuned against the solver at three skill levels. The figures are 16 editions per boss, first try, chest only:

| Day | Boss | HP | Solver spends | Good player wins | Casual player wins |
| --- | --- | ---: | ---: | ---: | ---: |
| Mon | Colonel Crumb | 105 | 553 | 88% | 56% |
| Tue | Sergeant Swamp | 165 | 455 | 100% | 63% |
| Wed | Bridge Baron | 150 | 88 | 88% | 75% |
| Thu | Major Mortar | 170 | 523 | 94% | 63% |
| Fri | Captain Crate | 165 | 440 | 88% | 38% |
| Sat | General Gale | 165 | 694 | 56% | 19% |
| Sun | Admiral Anvil | 150 | 579 | 69% | 63% |

"Good" reads 75% of the wind with ±2° and ±3 power of aim error. "Casual" reads 40% with ±4° and ±6. The Baron's low solver spend is the bridge: one well-placed shell under him is enough.

## Run it locally

Node.js 22.18 or newer runs the TypeScript sources as they are, so there is no compile step for the tests or the local server. Install, build the client once, then start the local server:

```sh
npm ci && npm run build && npm run dev
```

Open `http://127.0.0.1:8787/` for the feed card or `/index.html` for the game. Add `?user=name` to play as different people, each with their own bank and runs, and `&day=N` to play an earlier edition. For example, win day 4 as one user, then open today's game as another to watch that run. To try Play a Friend, open `/friend.html?user=a` and `/friend.html?user=b` in two windows.

## Deploy

```sh
npm run login      # once: sign in to Devvit with your Reddit account
npm run deploy     # build, then upload a new version of the app
npm run playtest   # build, then install it on your test subreddit
```

On the subreddit, choose **Post today's Tank Daily Boss Duel** from the moderator menu once. After that, the scheduler posts each new edition.

## Tests

`npm test` covers the engine, the solver and the server:

- **Engine:** determinism, ballistics and wind, damage falloff, the order the free kit, chest and bank are spent, driving (a world unit at a time, a whole cell of fuel per cell started, stopping short of water and at the foot of walls too tall to climb, every bridge drivable both ways), falling through the deck on every map, sinking, dazing, and locked boss intents.
- **Solver:** checks across the first five weeks of real editions.
- **Server:** login streaks, milestones and Streak Shields, buying tanks (a double tap pays once), replay validation, best-run boards, champion replays, sharing and friend-room turn order.

`npm run build` typechecks the server and client and fails if the bundle grows past its budget.

## Layout

```
src/engine   rules, maps, flight, terrain, boss AI, solver bot, scoring
src/render   three.js arena, each map's scenery, effects, tank models, driving feel
src/audio    mixer and map echoes, tank engines, wind and wildlife, sound effects, music
src/ui       React HUD, dock, aim pad, sheets
src/server   Devvit server: daily runs, leaderboard, bank, tasks and garage, friend rooms
src/shared   request and response types, the garage's tanks and prices
scripts      build, local server, in-memory Redis
test         engine and server tests
```

## Credits

Music: "Defiance" by Tanner Helland, from [tannerhelland/free-music](https://github.com/tannerhelland/free-music), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Trimmed to 150 seconds and loudness-normalised. All other sounds are synthesised in the game.
