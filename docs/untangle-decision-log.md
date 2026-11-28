# BootstrapDJ — untangle decision log

Date: 2026-11-27. Baseline: branch `dev` at 59879b81, working tree clean,
`tsc --noEmit` exit 0 (pre-existing baseline, not re-checked against a build).
Method: read-only structural audit over seven subsystems (four buckets: hidden link, needless link,
surplus, special case), one subagent each, every finding citing `path:line` and a cost. Findings are
the audit's self-report; the four marked VERIFIED were re-read during consolidation.
Nothing in this log was applied when it was written. Twelve items are now on `main` — see
*Fixed on main* below; the rest is unapplied.

## Fixed on main

| Fix | Commit |
|---|---|
| Share import reads the sharer's playlist (`share.ownerId`), not the importer's | 2eaf0758 |
| Playlist rows render `formatClock(track.duration)` (ms) instead of `formatDuration` (s) | f206801a |
| `stop()` clears `paused`, `pauseWhenEmpty`, `paused247` | ef5fafe7 |
| Documented `key:value` prefix flags parsed via one `parseFlagArgs` (`/sort`, `/autoplayconfig`) | 45cfe2de |
| `settings autoplayreset` clears the override instead of printing status | 4633dbc4 |
| `Context.defer()` defaults to the context's own ephemerality | 8dfe7a4d |
| `GuildDelete` clears the setup and 24/7 rows so a re-invite starts clean | 8f8027d2 |
| `TrackStart` records history and presence before the request-channel guard | eb29e648 |
| Setup janitor honours the guild `deleteafter` (including `0`) | 4b2ef87b |
| Dashboard rotation applies 0.2 Hz like `/rotation` | eb4370dd |
| Leaderboard keeps game rows when the queue has no attributed requesters | 2bdd00a0 |
| `/api/state` keeps schema defaults for read-only viewers | 3dbff10c |

## Verification

Every finding was re-checked against the source on 2026-11-28 (seven read-only verifiers, one per
fragment; 83 claims accepted). Six claims were wrong and are retracted here:

1. `core/Dispatcher.ts:701-713` — `seedFrom` is not the only unpersisted mutation and there is no
   10 s loss window: its only caller immediately calls `setAutoplay(true)` (`Autoplay.ts:80`), which
   persists at `Dispatcher.ts:763`, and `queueAutoplay` is also an unpersisted splice.
2. `commands/music/PlaySelect.ts:60-61` — `/join` cannot select a different node: it passes the same
   `nodeResolver` that `Queue.node` computes, and `Queue.create` collapses both with
   `givenNode ?? this.node`. Two policies, not three.
3. `commands/manage/247.ts:68-73` — not the only call site passing a node; `Join.ts:36-41` does too.
4. `commands/filters/Pitch.ts:29` — the commands do not each send all three fields: `Speed` sends
   `{speed}`, `Rate` sends `pitch=rate`, `Nightcore` sends `1.165/1.125/1.05`. The shared-object
   and stale-label cost is real; the mechanism description was not.
5. `commands/tools/Utility.ts:118` — the count cannot diverge: `CommandManager` overwrites the
   category with the directory name, so no command is ever `dev`.
6. `commands/tools/Guess.ts:65/:84` — `recordGameSession` writes `statsDaily.gameSessions`, not the
   game-score table `Leaderboard` reads; only `incrementGameScore` affects wins/plays.

Three items were also duplicated across fragments (`music` search-outage ×2, `dashboard` read-only
settings ×2), so the 66-item count is approximate: 44 fix groups plus 22 bugs, verified at bullet
level.

Deploy: `main` 3dbff10c was built and `DJBoot` + `dashboard` restarted on the bot host at 09:26 EDT;
the boot log shows `Bootstrap DJ#8001 is ready!`, `Lavalink node "Bootstrap Node" is ready!` and
`Successfully loaded slash commands in 1 guild(s)!`. Rollback commit is 59879b8 if needed.

Scope: `src/core`, `src/commands/{music,manage,tools,filters,owner}`, `src/dashboard`, `src/lib`,
`src/events`, `src/data`, `src/plugin`, `src/index.ts`, `src/ShardClient.ts`, `src/types.ts`.
Not audited: `src/generated` (Prisma client), `locales/`, `tests/`, `Lavalink/`, `.env`,
`application.yml`, and the ~2,300 lines of `src/core/player/*` outside the seams the core audit read.

## Top five by harm per line changed

All five are fixed on `main`; the hashes are in *Fixed on main* above. The entries below are the
findings as the audit reported them, kept as the rationale.

1. **VERIFIED — share import copies from the importer, so it imports nothing** (`commands/manage/Collection.ts:292`):
   `copyInto(client, request.authorId, share.name, destination)` reads `getSong(authorId, source)`, i.e.
   the importer's own playlist of that name, not the sharer's. `share.ownerId` is read nowhere in `src/`.
   Every import creates an empty playlist and reports 0 tracks.
2. **VERIFIED — playlist rows show a 1000× duration** (`dashboard/playlists.ts:73`, `dashboard/browser.ts:109,1696`):
   `duration` is `info.length` in ms, but the client `formatDuration` takes seconds, so a 3:45 track
   renders as ~62 hours.
3. **`stop()` leaves the player paused** (`core/player/PlaybackEngine.ts:288-304`): it clears current,
   queue, history, loop, autoplay and seeds but not `paused`/`pauseWhenEmpty`/`paused247`, so after
   `/pause` then `/stop`, `/pause` answers "already paused" and cannot resume.
4. **The autoplay override cannot be cleared through the documented paths** (`commands/manage/Settings.ts:124`,
   `AutoplayConfig.ts:31`): the `if (!value)` status return precedes the reset branch, and the prefix
   forms `reset:true` are not parsed, so the literal string persists as seeds.
5. **`/sort`'s documented form never parses** (`commands/music/Sort.ts:14,68-72`): the docs say
   `sort by:title order:asc` but the code reads `args[0]`/`args[1]` verbatim, so the documented
   invocation always answers "invalid field".

## Findings by package

## src/core

### Fix groups

- **Declare resumable playback state once, not as a hand-maintained mirror** — Dispatcher owns the state; NodeMigrator restates it in three parallel lists (the interface, `snapshot()`, and the field-by-field restore).
  - src/core/player/NodeMigrator.ts:9-30 — `ResumableState` re-declares 20 `Dispatcher` fields, re-copied at 55-80 and re-assigned at 126-142 plus volume/paused — adding one playback field that must survive a node switch needs three edits and nothing fails to compile if one is missed; the field silently reverts to its constructor default on every node migration (the next `pendingDefaultShuffle`-style flag would be lost on each switch).

- **One list of control-pad IDs**
  - src/core/BootstrapClient.ts:33-44 — `CONTROL_BUTTON_IDS` is a third hand-written copy of the ten IDs that `src/lib/Buttons.ts` renders and `SetupButtons.actions` handles; the gate at line 166 drops any other customId before `setupButtons` is emitted — an eleventh button added to the pad and its handler is silently dead (no log, no error), and a removed ID leaves an entry that can never fire.

- **One session-lease TTL policy**
  - src/core/Queue.ts:8 (used at 74) — a local `SESSION_LEASE_MS = 60_000` restates a number also hard-coded at `SessionLease.ts:4`/34, `SessionRestorer.ts:164` and `NodeConnect.ts:85` — five copies, two policies: only `sessionLeaseTtlMs()` knows the TTL must cover `SESSION_EMPTY_WAIT` (its comment at 161-163 describes the takeover that happens otherwise), so the next claimant copies Queue's constant and gets a lease that expires mid-restore.

- **One shuffle**
  - src/core/Dispatcher.ts:571-582 — a second Fisher-Yates sits beside `PlaybackEngine.shuffle` (src/core/player/PlaybackEngine.ts:324-330); this one returns a copy, the engine's mutates in place — seed/chart/seed-candidate paths use the copy (487, 612, 627, 656, 666) while `/shuffle` uses the engine, so an ordering-policy or seeded-RNG change must land twice and the two versions are not interchangeable at their call sites.

- **Type the command entry point as Context**
  - src/core/Command.ts:133-139 — the base `run(_client, _message: unknown, _args: string[])` disagrees with every implementation (`run(client, ctx: Context, args: string[])`) and both call sites (`MessageCreate.ts:244`, `InteractionCreate.ts:186`) — `unknown` is bivariantly assignable to `Context`, so the second parameter of the most-implemented method in the codebase is unchecked; a subclass that swaps ctx and args still compiles and fails at runtime.

- **Delete the per-guild sampler that no longer has a caller**
  - src/core/Dispatcher.ts:355-359 — `sampleListeners()` has zero callers, its "retained for direct callers" comment is false (the batcher uses `listenerStatsRows()`), and it calls `recordListenerStatsBulk` — one transaction per guild, the exact pattern `ListenerStatsBatcher.ts:14-18`/67 replaced with one batched write — so any future caller silently reinstates per-guild writes and bypasses the pending-row accumulation.

### Bugs

- src/core/player/PlaybackEngine.ts:288-304 — `stop()` clears current, queue, history, loop, autoplay, seed and seeds but never `paused` (nor `pauseWhenEmpty`/`paused247`) — after `/pause` then `/stop`, `Dispatcher.paused` stays true for the life of the dispatcher: `/pause` replies "already paused" and cannot resume (`src/commands/music/Pause.ts:12`), `listenerStatsRows()` returns `[]` so listener time stops accruing (Dispatcher.ts:333), and the dashboard renders the idle player as paused (`dashboard/shardApi.ts:170`).
- src/core/Context.ts:151-154 — `defer()` defaults to `ephemeral = false` instead of `this.ephemeral` — its only caller, `src/commands/owner/Guild.ts:227` (a command whose `ephemeral` defaults to true, Command.ts:127), publicly defers and then `editReply`s the guild dump; `scoped()`'s ephemeral flag is ignored on edit, so an owner-only command posts its output in the channel.
- src/core/Queue.ts:66 — `spawn()` registers the dispatcher before `applyDefaults()` runs (147) — the comment at 84-85 claims defaults land "before the player is advertised to callers", but `queue.get()` already returns it during the DB read, so a concurrent command can start the first track with default volume still pending and `pendingDefaultShuffle` not yet armed.
- src/core/Dispatcher.ts:701-713 — `seedFrom()` purges (persisting the pre-opener queue), then splices the opener and calls `isPlaying()`, which no-ops while a track is current — it is the only queue mutation that does not persist itself (compare `enqueue` persisting at 482); a restart inside the scheduler's 10 s persistence window drops the `/autoplay` opener.

### Good centralisation

- `PlaybackEngine` + `DispatcherAdapters`: one playback model over the dispatcher's own fields, with transport, retry backoff and generation guards in a single class; commands, events, dashboard and tests read the same objects instead of a parallel copy.
- `DestroyCoordinator`: teardown ordering plus `isCurrent`/`isShuttingDown` guards and session-preserve logic live in one class; `Dispatcher` and `DestroyHost` only supply capabilities.

### Not covered

- The remaining `src/core/player` modules were read only where Dispatcher delegates to them; AutoplayColdStart/Picker/Seeds, DeezerClient, PlaybackFailure, SessionWriter, the rest of SessionRestorer, TrackCodec/TrackIdentity and YouTubeMix (about 2,300 of the tree's 2,644 lines) were not audited.
- No build, tests or runtime: read-only audit, so type-level claims rest on TypeScript's method-bivariance rules rather than `tsc` output; out-of-core files (events/, commands/, lib/, dashboard/) were consulted only to price findings. Not filed under the 10-finding cap (verified zero callers, no cost stated): `Dispatcher.callPlayer`, `Dispatcher.affinityWeight`, `Queue.migrateToBestNode`, `Event.one`/`Event.fileName`, `ShoukakuPlayerPort.setVolume`/`hasTrack`.

## src/commands/music

### Fix groups

- **Make `defineMusicCommand` the only music-command constructor, adding the missing `cooldown` knob**
  - `src/commands/music/RemoveLast.ts:5-25` — one of 33 files that hand-build their own `Command` options; each repeats `category: 'music'`, `cooldown: 3` (`Radio.ts:28` is the exception), `slashCommand: true`, a literal `['SendMessages', 'ViewChannel', 'EmbedLinks']` list and a `player` rule block that takes only four shapes across the 33 files. The same client-permission list is declared twice more (`src/core/Command.ts:45`, `src/lib/musicCommand.ts:34`). Cost: a fourth required client permission is 33 file edits plus 2 constants; `CommandGate.ts:146` iterates `command.permissions.client`, so a file left behind silently drops the requirement. The factory cannot absorb every holdout as written: `cooldown` is hard-coded at `musicCommand.ts:51`, so the only command with a different cooldown cannot migrate.
  - `src/commands/music/MassRemove.ts:50` — player/queue preconditions are restated in 31 files. Eighteen raw commands hand-write the guard (seven `!player?.current` blocks at `Backward.ts:42`, `EndTime.ts:86`, `FairPlay.ts:37`, `Forward.ts:42`, `Replay.ts:38`, `ShuffleRepeat.ts:32`, `VoteSkip.ts:44`, plus ten `!player?.current || !player.queue.length` variants such as `Move.ts:55`, `Sort.ts:58`, `RemoveUser.ts:42`), and 17 of the 18 repeat the gate's `active` check; each carries its own message key (`queueEmpty`, `removeLast.empty`, `sortNoQueue`). Thirteen factory-built commands (`Shuffle.ts:10`) hold an `if (!player) return;` that cannot be reached because `requirePlayer` defaults true and the factory returns at `src/lib/musicCommand.ts:79-88`. Cost: one "queue is empty" state has ten different message keys, the condition that matters (`queue.length`) lives in no metadata and cannot be shared, and the reader cannot tell which commands actually tolerate a missing player. `Requested.ts:41` (`active: false`) uses the same guard to reject a queue whenever no track is playing.

- **Acquire the guild's dispatcher through `resolvePlayer`, not `queue.get()` plus per-command rebuilds**
  - `src/commands/music/Backward.ts:41` — 29 of the 33 raw commands read `client.queue.get(guild.id)` and would mutate the stale dispatcher `PlayerResolver` exists to replace; its header (`src/lib/PlayerResolver.ts:5-12`) records the exact "reply done to a player nobody can hear" failure. The read is safe only because both adapters call `refreshStalePlayer` immediately before `command.run` (`src/events/client/MessageCreate.ts:237`, `InteractionCreate.ts:179`); the only other `.run()` sites (`src/commands/tools/Utility.ts:193`, `src/commands/filters/Filter.ts:101`) skip both the hook and the gate. Cost: an unwritten call order is the sole guarantee — any new entry path re-enables the stale-player bug with no failure signal.
  - `src/commands/music/PlaySelect.ts:60-61` (`PlayLeave.ts:86-87`, `PlayRecent.ts:49`, `Radio.ts:94-95`, `Autoplay.ts:67-68`) — five commands re-derive "create if missing or stale" instead of calling `resolvePlayer`, losing its stored-channel fallback and its explicit rebuild error (`PlayerResolver.ts:24-38`); with the pre-run hook in place the `isStale` half can never be true. Cost: `queue.create` has seven call sites on this surface with three policies — these five copies, `src/lib/PlayRequest.ts:111`, and `Join.ts:36-41`, the only caller that passes `nodeResolver(client.shoukaku.nodes)`. `/join` can therefore select a different Lavalink node than every other command, and nothing says why.

- **Resolve a Lavalink query and translate its load result in one module**
  - `src/commands/music/Top.ts:42` (`Artist.ts:51`, `Album.ts:52-55`, `PlaylistSearch.ts:52`, `PlayLeave.ts:56`, `PlaySelect.ts:63`, `Song.ts:56-58`, `Lyrics.ts:184-186`) — the same `client.queue.search(query, await resolveSearchEngine(client, ctx))` is written in eight files; only `Song.ts:46` and `Lyrics.ts:174` test `client.queue.hasNode` first. `Queue.search` returns `null` when there is no node (`src/core/Queue.ts:246-250`), so six commands answer "no results" for an outage and two answer "no node". Cost: the precondition has two policies for one state, and every search change (engine, limit, retry) is eight edits.
  - `src/commands/music/PlaySelect.ts:74-81` (`PlayLeave.ts:67-74`, `PlaylistSearch.ts:75-83`, and the switch at `src/lib/PlayRequest.ts:114-217`) — four list extractors over `loadType`, while the single-track case already has `Utils.firstTrack` (`src/lib/Utils.ts:73-85`). The caps disagree: `/play` rejects a playlist over `maxPlaylistSize` and takes one SEARCH result (`PlayRequest.ts:89-103`), `/playleave` slices to `maxPlaylistTracks || maxPlaylistSize` (`PlayLeave.ts:91-94`) and to 50 SEARCH results (`:73`), `/playselect` offers every result. Cost: the same URL queues a different list depending on the command, and a new `LoadType` is four edits.

- **Read recent playback from one source**
  - `src/commands/music/RecentlyPlayed.ts:32` — reads only `player.history` (empty at boot, one entry after a session restore at `src/core/player/SessionRestorer.ts:400`, capped at 100 in memory at `PlaybackEngine.ts:192-193`), while `PlayRecent.ts:55` reads the durable `getRecentTracks` table and falls back to history (comment at `:51-54`). Cost: `/recentlyplayed` and `/playrecent` answer "what played recently" from different data with different retention, so after a restart the viewer says nothing while the queuer can still replay the table's rows.

- **Make the sort-field list one table**
  - `src/commands/music/Sort.ts:73` — the valid-field array is a fourth representation of the same four values, beside the `SortField` union (`src/lib/QueueTools.ts:3`), the extractor switch (`QueueTools.ts:19-30`) and the slash choices (`Sort.ts:33-38`). Cost: adding a field is four edits across two files; adding it to the type and switch but not this array makes `/sort` answer "invalid field" for a field it can sort, and the `as SortField` cast at `:68` hides that until runtime.

- **Give `Context` typed option accessors**
  - `src/commands/music/Sort.ts:68-72` (`Requested.ts:51-53`, `RemoveUser.ts:52-54`, `PlayLocal.ts:10-14`, `Autoplay.ts:49-53`) — five commands re-open `ctx.interaction.options` because slash args arrive stringified (`src/core/Context.ts:137-141`), contradicting the class's own contract that commands never inspect transport (`Context.ts:42-48`). Cost: every typed option re-invents its prefix form, and the copies already disagree — `/requested` defaults to the author, `/removeuser` strips `<@!>` and fetches, `PlayLocal` falls back to `attachments.first()`.

- **Keep per-guild stop-at and vote state with the player, not in command modules**
  - `src/commands/music/VoteSkip.ts:8` (`EndTime.ts:15`) — module-level `Map`s with lifecycle exports (`VoteSkip.ts:11`, `EndTime.ts:18`/`:27`) are imported by the player lifecycle (`src/events/player/PlayerDestroy.ts:6-7`, `TrackStart.ts:19`). Cost: teardown and track-start now depend on two command files; moving or renaming either breaks cleanup, and no other surface (dashboard, plugin) can see or cancel a pending stop-at or vote.

### Bugs

- `src/commands/music/Sort.ts:14` documents `sort by:title order:asc`, but `Sort.ts:68-72` reads `args[0]`/`args[1]` verbatim, so the only documented invocation passes `by:title` as the field and always answers "invalid field"; there is no slash form that accepts that syntax either.
- `src/commands/music/Requested.ts:73` and `SessionStats.ts:53` interpolate `track.info.uri` without the `?? ''` that `Queue.ts:29` and `Nowplaying.ts:42` use; `uri` is optional in Shoukaku (`node_modules/shoukaku/dist/index.d.ts:244`), so a track without one renders `[title](undefined)`.
- Six search commands (`Top.ts:43-51`, `Artist.ts:53-60`, `Album.ts:56-63`, `PlaylistSearch.ts:53-60`, `PlaySelect.ts:64-72`, `PlayLeave.ts:57-65`) report a Lavalink outage as "no results", while `Song.ts:46` and `Lyrics.ts:174` report "no node" for the same `null` from `Queue.search`.

### Good centralisation

- `src/lib/musicCommand.ts:43-91` plus `src/lib/PlayerResolver.ts` — the 20 migrated commands contain no `client.queue.get` and no copy of the default permission set; one factory supplies the guild guard, stale rebuild, missing-player reply and slash plumbing.
- `src/lib/QueueTools.ts:7-89` — one owner for track identity, dedupe, stable sort, time parsing and 1-based range removal, shared by ten command files and `SongBlacklist.ts:5`, so no command re-derives a track key.

### Not covered

- Read-only static audit of all 53 files under `src/commands/music`. No build, tests, lint or git history, so I cannot say which of the two constructor styles is newer or whether the 33 raw commands are mid-migration rather than abandoned.
- Kept outside scope: the rest of `src/core`, `src/events`, `src/dashboard` and `src/plugin` (read only to confirm call order or a shared helper), `locales/` (so message keys are confirmed to exist in code, not to be translated), `src/generated`, `.env`, `application.yml` and `Lavalink/`.

## src/commands/manage

### Fix groups

- **Settle one playlist vocabulary and one playlist surface** — `Add`/`Create`/`Delete`/`Save`/`Load`/`List`/`RemoveSong` each repeat an action `Collection` already offers (`Collection.ts:81-101` lists all seven among its 19 actions), in a second i18n namespace (`longtail:manage.add|create|…` vs `longtail:collection.*`, both present in all 16 locale trees). The row/key/load-type decoding those commands need is also copied rather than shared.
  - `src/commands/manage/Add.ts:9-22` vs `src/commands/manage/Collection.ts:525-528` — the same `LoadType` → track-list mapping written twice with different policy: `add` keeps one search hit and counts duplicates, `playlist add` keeps 20 and reports none. Cost: the same query fills a different playlist depending on which of the two commands is typed, and a new `LoadType` (or a change to the search-hit cap) must be made twice; neither file references the other.
  - `src/commands/manage/RemoveSong.ts:8-14` and `src/commands/manage/Collection.ts:46-52` — two more copies of "what identifies a track", beside `src/core/player/TrackIdentity.ts:10-15` and `src/data/prisma.ts:5-12`, under three different names (`keyOf`, `songKey`, `trackKey`). Cost: the store writes keys with the `data/prisma` version, which returns `null` when it cannot derive one, while both removal paths compute `track.encoded`; a row added that way can never be matched for removal, and any identity change (source prefix, YouTube id normalisation) is a four-file edit that no symbol ties together.
  - `src/commands/manage/Collection.ts:37-44` and `src/commands/manage/Load.ts:12-19` (also `src/lib/PlaylistExport.ts:29-36`) — three decoders for "a stored row may be one track or a legacy array". Cost: a row-encoding change touches three modules plus the two data-layer readers (`data/playlists.ts:60`, `data/prisma.ts:37`), and `Collection.view:399-407` uses none of them, so a legacy row renders "Unknown Track" while `playlist load` from the same row enqueues its tracks — one command, two answers about the same data.

- **Extract the playlist → queue routine shared by `load` and `playlist load`**
  - `src/commands/manage/Load.ts:79-104` vs `src/commands/manage/Collection.ts:600-625` — the same 25-line pipeline (create/replace the player, read `getPlayLimits`, loop rows, `queueHasRoom`, `buildTrack`, `enqueue`, `seedPlaylist`, `isPlaying`) written twice; a third variant already lives in `src/lib/SetupSystem.ts:288-298`. Cost: the copies have drifted — `Collection.load` rejects anything that is not a guild voice/stage channel (`Collection.ts:585-590`), `Load.ts:81` passes `ctx.voiceChannel` straight into `queue.create` — so `!load` can hand the queue a channel type the other path refuses; queue-cap or seeding changes have to be applied to each copy separately.

- **Let one settings module own what each key accepts** — the accepted vocabulary of a guild setting is defined in `src/dashboard/state.ts` (`validateSetting` at `:69-115`), while `/settings`, `/autoplayconfig` and `/language` each re-derive a subset of it.
  - `src/commands/manage/Settings.ts:238-256` vs `src/dashboard/state.ts:70-114` — the command enforces only a 200-character cap, an `ephemeral` boolean and the language whitelist; the dashboard enforces 1000 characters, 11 booleans, 16 integer ranges, three repeat modes and three autoplay sources. Cost: `settings defaultrepeat loop`, `settings defaultvolume 500` and `settings maxqueue abc` are stored and confirmed, then silently ignored/clamped by the consumers (`core/Queue.ts:82-94` only accepts exact literals, `lib/PlayLimits.ts:27-33` falls back on NaN), while the same input is rejected with a message in the dashboard — the admin cannot tell a no-op from a success.
  - `src/commands/manage/AutoplayConfig.ts:10-22,131-135` vs `src/commands/manage/Settings.ts:156-180` vs `src/dashboard/state.ts:55-62,185-188` — the source whitelist, the 10-seed cap and the default-source precedence are written three times. Cost: a fourth source or a different cap is a three-file edit with no shared symbol, and the two commands already disagree on the same input — `settings techno` errors (`Settings.ts:157-159`) while `autoplayconfig techno` silently becomes a curated seed (`AutoplayConfig.ts:117-121`).
  - `src/commands/manage/Language.ts:94-119` and `src/commands/manage/Settings.ts:243-256` — both validate and write the `language` setting; the language-menu text is built twice (`Language.ts:12-14` vs `Settings.ts:248-252`) and only `Language.set` calls `ctx.setLanguage`. Cost: `settings language de` writes the new locale but confirms in the old one for that reply, and any new language rule (fallback locales, regional aliases) has to be added to both commands.

- **Give the command layer a positional argument contract** — 11 of the 20 files branch on `ctx.isInteraction` and read `ctx.interaction.options` directly because `Context.args` is a flat list of only the supplied options (`core/Context.ts:137-141`, `events/client/InteractionCreate.ts:126`), not a declaration-order tuple. Each command therefore keeps its own second parser.
  - `src/commands/manage/Collection.ts:164-215` — 50 lines reconcile the two orderings, with the rule ("prefix puts the target immediately after the source name; the slash option order has two empty slots before it") only in comments; `Dj.ts:70-83`, `Mappings.ts:67-108`, `Settings.ts:60-73`, `RemoveSong.ts:73-82` and `List.ts:47-54` repeat the same branch. Cost: every option is declared twice (constructor option + hand-written index) and the pairs drift — `load` takes `args.join(' ')` (`Load.ts:71`) while `playlist load` takes only `args[1]` (`Collection.ts:198`), so `!load road trip` works and `!playlist load road trip` searches for "road"; `mappings` accepts a trailing `server|user` token for the scope in prefix only (`Mappings.ts:95-100`), so an expansion whose last word is "user" cannot be expressed at all.

- **Delete the slash surface from `autoplayconfig`**
  - `src/commands/manage/AutoplayConfig.ts:48,49-74,108-115,191-194` — `slashCommand: false` means `CommandManager.ts:65` never serialises the command, yet the file keeps an options block and two interaction-only branches (~40 lines). Cost: the only invalid-source error sits on the unreachable path (`:191-194`), so the prefix path has no equivalent check, which is how the documented `source:` syntax silently becomes seeds (bug below); readers also assume the slash shapes exist.

- **Drop the single-caller node argument from `queue.create`**
  - `src/commands/manage/247.ts:68-73` — passes `client.shoukaku.options.nodeResolver(client.shoukaku.nodes)`, the exact expression `Queue.create` defaults to (`core/Queue.ts:37-40,118,130`), and is the only one of 16 call sites to use the fourth parameter. Cost: `givenNode` exists for this one caller and is sampled earlier than the default, so `247` alone can spawn against a node the queue would already have replaced; removing the argument makes the call identical to every other path.

### Bugs

- `src/commands/manage/Collection.ts:292` — `import` calls `copyInto(client, request.authorId, share.name, destination)`, but a share belongs to `share.ownerId` (`prisma/schema.prisma:95-100`) and `getSong` is keyed by `userId + name` (`data/playlists.ts:130-137`). Every share import reads the importer's own playlist of that name — normally none — creates the destination, and reports a successful import of 0 tracks. `ownerId` is never read anywhere in `src/`.
- `src/commands/manage/Settings.ts:124-145` — the autoplay status branch `if (!value) return …` runs before `if (key === 'autoplayreset')`, so `settings autoplayreset` shows the autoplay status and never deletes the row; the reset only works if a dummy value is supplied, and `autoplayreset` is advertised by `lib/SettingsSchema.ts:3` with no hint that a value is required.
- `src/commands/manage/AutoplayConfig.ts:31-34` with `:117-121` — the documented prefix examples are not parsed: `autoplayconfig source:chart` stores `source:chart` as a curated seed, and `autoplayconfig reset:true` stores `reset:true` as seeds instead of clearing the override, because `readInput` only understands bare `chart|curated|legacy|reset`.
- `src/commands/manage/Collection.ts:545-558` — `rename` creates the target, copies every row and deletes the source instead of calling `db.renamePlaylist` (which exists at `data/playlists.ts:24-37` and is what the dashboard uses). Cost: a rename re-inserts every track, drops any row `copyInto` cannot parse (`Collection.ts:226-228` silently `continue`s), and leaves both playlists if the delete fails; existing share codes keep pointing at the deleted name.
- `src/commands/manage/Mappings.ts:181-212` — the command validates that the expansion's first word is a real command but never that the trigger is not one, while its sibling `Alias.ts:177-179` explicitly refuses to shadow a command; `events/client/MessageCreate.ts:157-170` resolves mappings before command lookup, so a ManageGuild holder can remap `settings` or `help` for every prefix user in the guild.

### Good centralisation

- Reply transport is one surface: all 20 files send through `Context.sendMessage` (`core/Context.ts:216`) and take colours from `client.color.*`; none calls `interaction.reply`, `message.reply` or `editReply` directly, so deferral, ephemerality and auto-delete are decided in one place.
- Playback admission is extracted: both load paths call `getPlayLimits`, `queueHasRoom` and `rejectBlacklistedRequester` (`Load.ts:70,82,93`; `Collection.ts:594,603,614`), and every playlist search goes through `resolveSearchEngine` (`lib/SearchEngine.ts`) rather than re-deriving the engine; playlist persistence is likewise funnelled through `data/server.ts` → `data/playlists.ts`, so queue caps, blacklist wording and dedupe stay single-sourced even though the loops that use them do not.

### Not covered

- Other command folders (`music/`, `filters/`, `tools/`, `owner/`), `src/core/**`, `src/events/**` (read only for mapping/arg resolution), `src/plugin/**`, and `src/dashboard/**` beyond `state.ts` (read only to compare settings validation). The known-intentional split of the setup panel between `Setup.ts` and `lib/SetupSystem.ts` was not treated as a finding.
- Localisation: only the `en-US` catalogues were inspected for the duplicated playlist/settings namespaces; the other 15 locales were not diffed for missing or stale keys. No execution: no build, tests, or runtime exercise, so every item above is static reading.

## src/commands/tools+filters+owner

### Fix groups

- **Make one filter descriptor table drive the commands, the `/filter` router and the dashboard**
  - `src/commands/filters/Filter.ts:7` — `SIMPLE`/`VALUED` is a hand-kept copy of the 13 filter commands and of the dashboard catalogue (`src/dashboard/filters.ts:35` `EFFECTS`, `:98` `FILTERS`); the `distortion`→`distorsion` bridge is written by hand at `Filter.ts:10` and again at `dashboard/filters.ts:116`. Cost: a new or renamed filter is invisible in `/filter` (unknown-filter reply) or absent from the dashboard, and nothing fails at build time.
  - `src/commands/filters/Pitch.ts:29` (`Rate.ts:34`, `Speed.ts:29`, `NightCore.ts:15`) — four commands write the one Lavalink timescale object, each sending all three fields with `1` for the other two, and `src/lib/filterCommand.ts:166` appends its label without clearing siblings. Cost: `pitch 2` then `speed 1.5` leaves `/filters` listing both and `filterValues.pitch === 2` while the last timescale write has reset pitch; the dashboard declares these four mutually exclusive (`dashboard/filters.ts:129` group `timescale`, cleared at `:191`), the commands do not.
  - `src/commands/filters/Rotation.ts:10` (`8d.ts:12`) — Rotation and 8d are the same DSP call under two labels; the dashboard groups them (`dashboard/filters.ts:104`) and uses a different value (`:68`). Cost: enabling both lists both, and toggling either off calls `setRotation()` and removes the other's effect while its label stays in `/filters`.
  - `src/commands/filters/Pitch.ts:15` (`Speed.ts:15`, `Rate.ts:18`) — the per-filter `options` blocks declare an `Integer` for pitch (handler accepts 1–5 continuous, `Pitch.ts:25`), an `Integer` for speed with a 0.5 floor in `numericFilter`, and 0.5–5 bounds in `Rate.ts:24`; `defineFilterCommand` sets `slashCommand: false` (`src/lib/filterCommand.ts:59`), so `CommandManager` never serialises them and the only option Discord sees is the generic unbounded `value` generated at `Filter.ts:57`. Cost: two contradictory option definitions per filter, and the translated `metadata.pitch.options.number` is computed then discarded.

- **Route `/filter` and `/utility` through the same gate as every other command**
  - `src/commands/tools/Utility.ts:193` — `command.run(client, ctx, [])` forwards straight past `evaluateCommand`; the only gate call sites are `src/events/client/MessageCreate.ts:244` and `InteractionCreate.ts:186`. Cost: `/utility stats` runs even when `stats` is listed in `disabledcommands`, and the target's cooldown and `permissions.user` are never applied.
  - `src/commands/filters/Filter.ts:101` — same direct `run`, and the router declares `user: ['ManageGuild']` (`Filter.ts:43`) for every subcommand. Cost: `/filter 8d` demands ManageGuild while the directly-invokable `!8d` declares `user: []` (`8d.ts:7`), so one effect has two permission models and a filter's own `user`/`permissions` metadata never applies on the slash path.

- **Derive the utility page list and the command-count pages from one registry projection**
  - `src/commands/tools/Utility.ts:17` — the page set is split four ways: `TARGETS` (11 entries, two of which `commands`/`dashboard` are intercepted at `:100`/`:138`), a separately built `BLACKLIST_OPTION` (`:40`), and the `songblacklist` branch at `:178`; the 16 locale catalogues carry exactly the 11 `TARGETS` keys and none has `metadata.utility.options.songblacklist`. Cost: the one page added outside `TARGETS` renders untranslated in every language, and the page list lives in code plus 16 catalogues with nothing tying them together.
  - `src/commands/tools/Utility.ts:118` — `count: client.commands.size` counts everything, while `Help.ts:50` and `Categories.ts:31` both drop `category === 'dev'`. Cost: `/utility commands` and `/categories` report different totals for the same registry, and the "skip dev" rule is written twice in two files and not at all in the third.

- **Give process termination one owner**
  - `src/commands/owner/Restart.ts:37` — after the embed, the entire body is `setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1000)`, identical to `Shutdown.ts:37`. Cost: restart and shutdown are the same signal with the same delay; "restart" only differs because something outside the repo respawns the process, and any change to the signal or delay must be made twice with no test saying so.

- **Make the profile field list one table**
  - `src/commands/tools/Profile.ts:181` — the field set is written three times: the slash choices (`:45`), the `if/else` chain (`:181`–`:270`, one branch and one error embed per field), and the description (`:42`, which still advertises only "color, bio, privacy, visible" although eight keys are accepted). Cost: adding a field is four edits, and the description has already drifted, so `background`, `avatarshape`, `avatarborder` and `servervisible` are undiscoverable from `/help`.

### Bugs

- `src/dashboard/filters.ts:68` applies `setRotation({ rotationHz: 0 })` for `rotation` while `src/commands/filters/Rotation.ts:10` applies `0.2`: the dashboard checkbox reports the filter active and produces no audible rotation.
- `src/commands/tools/Leaderboard.ts:73` returns the "no requests" embed whenever a player exists with no attributed requester, discarding the `gameLines` fetched at `:32`; both other branches show them, so game wins vanish from `/leaderboard` when the player has no attributed requests.
- `src/commands/tools/Guess.ts:65` and `:84` fire the two writes `Leaderboard` reads (`recordGameSession`, `incrementGameScore`) with `.catch(() => {})` / `.catch(() => null)`; a failed write silently under-reports wins and plays with no log line.
- `src/commands/tools/Profile.ts:42` advertises four of the eight keys the command accepts, so half the editable fields cannot be found from the help text.

### Good centralisation

- `src/lib/filterCommand.ts:43` — one `defineFilterCommand` supplies the guild guard, `resolvePlayer` call, missing-player copy, permission shape and reply lifecycle for all 13 filter files; each file is a descriptor, so per-filter code is only its DSP call and its copy.
- `src/core/Command.ts:114` plus `src/lib/CommandGate.ts:77` — permissions, player rules, cooldown and dev access are normalised once and enforced in one gate, with `isOwner` failing closed (`CommandGate.ts:68`), so the seven owner commands carry no bespoke authorisation code.

### Not covered

- `src/core/**` (Dispatcher, Queue, Shoukaku wrapper), `src/data/**`, `src/events/**` (read only for gate call sites), and `src/dashboard/**` beyond `filters.ts` and `state.ts`, which were read only to confirm the filter-catalogue duplication.
- No execution: no tests, build, or runtime exercise, and no `git log`/`blame`, so the age and intended direction of the `rotationHz` 0-vs-0.2 divergence is unknown.

## src/dashboard

### Fix groups

- One play pipeline: route both dashboard add paths through the bot's PlayRequest
  - playback.ts:112 — [hidden link] `addDashboardSong` re-implements PlayRequest.ts:114-176 end to end (LoadType dispatch, playlist cap, blacklist, `checkTrack` loop, `seedPlaylist`), and playlists.ts:234-301 is a third variant. The caps have already diverged: playback.ts:153 slices a playlist by `client.config.maxPlaylistSize` while PlayRequest.ts:143 slices by `limits.maxPlaylistTracks`, so the same playlist URL queues different counts from slash and dashboard. Cost: a queue-limit or blacklist rule has to be added in three places, and the two the command suite does not cover fail silently.
- One HTTP/envelope/param layer for the public and control servers
  - server.ts:131 — [hidden link] `readBody` + the "must be an object" check + the 64 000-byte cap (server.ts:37, control.ts:35) are copied verbatim into control.ts:62-90. Cost: a body-limit or envelope change is made twice, and embedded vs sidecar mode already disagree on how a rejected body surfaces.
  - server.ts:606 — [hidden link] the 1..90-day clamp is copied at control.ts:235-238 (the sidecar clamps, then the dashboard clamps again), and the `shuffle` coercion `=== true || === 'true'` is copied at server.ts:692 / control.ts:359. Cost: one API rule, four sites, no shared definition; a new bound reaches only the mode that was edited.
  - server.ts:645 — [hidden link] playlist action dispatch exists three times: server.ts:645-654 and 672-682, control.ts:294-306 and 330-350, remoteHost.ts:229-303. Cost: adding an action means editing all three; miss control.ts and it 400s only in sidecar mode.
- Derive the settings form from the bot's schema
  - browser.ts:183 — [hidden link] GROUPS/LABELS/DESCRIPTIONS (183-320), BOOLEAN_KEYS (322-334) and NUMERIC_KEYS (346-363) restate state.ts:10-42 and SettingsSchema.DEFAULTS; LANGUAGES (153-170) restates `SUPPORTED_LANGUAGES` (lib/i18n.ts:54); page.ts:1059 `maxlength="50"` restates `NAME_LIMIT` (playlists.ts:18). Nothing compares them. Cost: a new numeric setting that misses NUMERIC_KEYS renders as free text and bounces as a 400 toast, a 17th locale works in the bot but is unpickable in the dashboard, and a raised name limit is still clipped by the form.
- Make viewer rights one payload
  - server.ts:472 — [surplus] every `/api/state` response ships `permissions` (already resolved at 458) and browser.ts never reads it; the client builds `state.access` at browser.ts:805-811 from the `/api/guilds` snapshot taken once at boot, so the field is dead weight and `state.access.listen` (browser.ts:26) is never assigned or read (`setListenUi` uses `data.audio.canListen`). Cost: two definitions of the same rights that can disagree (see Bugs).
  - server.ts:473 — [special case] the read-only branch substitutes `{}` for the DEFAULTS that `initialState` deliberately fills in (state.ts:158), contradicting the comment at state.ts:146-148. Cost: every non-manager gets an empty settings object, so `state.language` (browser.ts:792) collapses to en-US and the dashboard's language support becomes manager-only.
- Ship copy from the catalogs instead of a hand-kept key list
  - page.ts:678 — [hidden link] `DASHBOARD_COPY_KEYS` (678-718) plus `LONGTAIL_DASHBOARD_COPY_KEYS` (724-972) must list every key the client passes to `copy()`, split across two namespaces chosen by `chrome()`/`legacy()` (page.ts:9-16) and merged into one flat payload; `dashboardCopy()` (974-988) translates all of them for all 16 languages on every page render. Cost: one new string = browser.ts + page.ts + locale file, and the failure modes differ — a missing longtail key is dropped so the client fallback wins (984), a missing legacy key renders the raw key name.
- Delete the settings-invalidation chain nothing calls
  - cluster.ts:239 — [surplus] `clearSettingsCaches()` is the only shard-wide settings invalidation and has no caller, while control.ts:221 clears the local cache that `GuildStore.applySettings` already cleared (data/guilds.ts:104); the effective invalidation is the 5 s TTL at data/guilds.ts:11. Cost: other shards serve stale settings after a dashboard save and the function written to prevent that is dead.
  - state.ts:238 — [surplus] `saveSetting()` is documented as the "single-key compatibility wrapper for the reset button and API clients" and has no caller (the reset button posts through `saveSettings`); shardApi.ts:151 `dashboardGuildIds()` has none either — cluster.ts:107 calls `client.dashboardLocalGuildIds`. Cost: two exported entry points that send a reader down a path production never takes.

### Bugs

- playlists.ts:73 + browser.ts:1696 — `PlaylistTrack.duration` is `info.length` in milliseconds, but `renderPlaylistDetail` formats it with `formatDuration()` (seconds); the queue at browser.ts:738 uses `formatClock()` for the same value. Every playlist row shows a 1000× duration (a 3:45 track renders as "62:30").
- playback.ts:139 and playlists.ts:171 — both dashboard search paths pass `client.config.searchEngine`, ignoring the guild `searchtype` that SearchEngine.ts:16 applies to interactions. The dashboard's own settings form offers "Search engine" (browser.ts:193/239), so the setting silently does nothing for dashboard adds.
- server.ts:473 — read-only viewers receive `settings: {}` instead of the DEFAULTS `initialState` built, so with browser.ts:792 every non-manager sees the dashboard in en-US regardless of the guild language.
- browser.ts:805 — `state.access` comes from the boot-time `/api/guilds` response and is never refreshed, although `/api/state` already returns fresh `permissions`; a member who loses DJ rights keeps seeing enabled controls (and collecting 403s) until a reload.

### Good centralisation

- The player read path is single-sourced: PlayerStateCache (playerCache.ts:36-71) collapses per-guild reads with one in-flight refresh, PlayerEventHub (events.ts:170-180) broadcasts only when the serialised snapshot changes, and both the SSE route and `/api/player-state` read the same cache.
- Filter metadata lives once (filters.ts:98-180, including range and the mutually-exclusive group) and is serialised to the client by state.ts:134-144, so the browser never re-declares filter ids; guild rights are likewise decided in one function (shardApi.ts:100-133) used by the guild list and every route check.

### Not covered

- browser.ts:1100-1460 (WebCodecs decode, scheduling, reconnect timing) was read only for the access/stream-cap contract, not audited for correctness; page.ts CSS (22-630) and the login-page styles were not reviewed.
- Locale files were checked only for key existence/count parity, not for translation quality; tests were spot-checked only — note tests/dashboard-ui.test.mjs asserts literal fragments of the emitted script (e.g. `disconnectButton.style.display = …`), so it will couple any browser.ts refactor to those strings.
- config.ts mode switching and the non-dashboard callers of these modules (core/BootstrapClient, lib/PlayRequest, data/*) were only read far enough to judge the links above.

# BootstrapDJ — src/lib structural audit (read-only, static)

## src/lib

### Fix groups

- **Resolve a guild's effective settings once, from one defaults table**
  - src/lib/SettingsSchema.ts:10-11 — `DEFAULTS` advertises `searchtype: 'dzsearch'` and `maxqueue: '200'`, but the enforcing paths never read it and fall back to env: PlayLimits.ts:37 uses `client.config.maxQueueSize` (default 100, config.ts:113) and SearchEngine.ts:16 uses `client.config.searchEngine` (default YouTube, config.ts:106). `/settings` renders `DEFAULTS` (Settings.ts:227) and the dashboard merges it (state.ts:169) — so a guild with no rows is shown "200 songs / Deezer" while the bot caps it at 100 and searches YouTube; saving any dashboard setting persists the merged value (browser.ts:2166-2170 → state.ts:206-234), permanently replacing `MAX_QUEUE_SIZE` with 200.
  - src/lib/PlayLimits.ts:27-33 — third copy of the "blank = unset, finite and ≥0 else fallback" rule (ResponseMode.ts:17-21 is the second), and the only copy that returns a number rather than `null`; SetupSystem.ts:485 uses neither and takes its grace period from `client.config.deleteAfter`, while ResponseMode.ts:13-16 documents `0` as "never auto-delete" — a guild that set `deleteafter=0` still has request-channel messages purged at 10 s, and one that set 60 s is purged at 10 s.

- **Route the request channel through the /play pipeline instead of a second copy of it**
  - src/lib/SetupSystem.ts:289-313 — re-implements PlayRequest.ts:140-178 and has already drifted: no `maxPlaylistLength` check (PlayRequest.ts:146-150), and `player.enqueue(track, true, false)` per track instead of `enqueue(pl, false, false)` + `seedPlaylist(accepted)` (PlayRequest.ts:157-166) — a playlist pasted into the request channel ignores the guild's total-length cap, and autoplay is seeded from the last accepted track instead of the playlist lanes.
  - src/lib/SetupSystem.ts:230-238 — the blacklist refusal is hand-rolled (entry lookup + transient + return) instead of `rejectBlacklistedRequester` (SongBlacklist.ts:160-178), which PlayRequest.ts:28, Load.ts:70 and Collection.ts:594 call, and `checkTrack` then re-tests the same set (PlayLimits.ts:70) — three shapes of one refusal that must agree on wording and on what "barred" means, and two settings reads per request where one would do.

- **Charge the cooldown once, on the command, after the stateless checks**
  - src/lib/CommandGate.ts:252 — the `@everyone`/`@here` refusal runs after the timestamp is written at :234-250 — a refused message still burns the user's cooldown, so the next legitimate command is answered with "wait 3s" instead of running.
  - src/lib/CommandGate.ts:227 — the bucket key is `input.commandKey`, which MessageCreate.ts:210 fills with the typed token — `!skip`, `!s` and `/skip` are three separate buckets for one command, so alternating spellings bypasses the cooldown entirely.

- **One queue-cap predicate**
  - src/lib/PlayLimits.ts:84-86 — recomputes the exact expression `queueHasRoom` already owns at :53-57, thirty lines above — changing what "room" means (pending tracks, current track, `>=` vs `>`) is a two-place edit inside one file, and the exported predicate's five callers (dashboard/playlists.ts:288, Load.ts:93, Collection.ts:614) keep the old rule.

- **One factory for the music/filter command surface**
  - src/lib/musicCommand.ts:43-90 / src/lib/filterCommand.ts:43-86 — the same anonymous-class scaffold (guild guard, `resolvePlayer`, missing-player embed, permission shape) written twice for 20 music and 13 filter command files, and the per-factory constants it adds are dead or duplicated: `category` (musicCommand.ts:49, filterCommand.ts:49) is overwritten by CommandManager.ts:61 with the folder name, and `cooldown: 3` (both :51) duplicates Command.ts:121 — adding one precondition is a two-file edit nothing links, and Help/Categories group by folder, so no factory can put a command in the `dev` category.

- **One audit-channel poster**
  - src/lib/GuildNotice.ts:57-59 — resolves `config.logChannelId` with a REST `fetch` + `instanceof TextChannel`, while BotLog.ts:22-27 uses `channels.cache` + `isSendable()` — for the same channel the uncached case gets a join notice and silently drops audit lines, and every new caller has to pick which policy to copy.

- **Keep shipped assets inside the project**
  - src/lib/SetupSystem.ts:23 — `LIVE_BADGE_PATH = '/root/EarlTheEar/assets/live.png'` is an absolute path into another application's deployment; `withLiveBadge` (:59-69) only checks `existsSync`, so on any other host — or after EarlTheEar moves — the LIVE badge vanishes with no log line, and this repo cannot ship the image it renders.

### Bugs

- Request-channel playlist play skips the `maxPlaylistLength` cap and seeds autoplay from one track: SetupSystem.ts:290-298 vs PlayRequest.ts:143-166.
- `maxqueue` and `searchtype` defaults disagree between what `/settings`/dashboard report and what is enforced (200 vs `MAX_QUEUE_SIZE` 100; `dzsearch` vs `SEARCH_ENGINE` YouTube), and a dashboard save writes the reported value: SettingsSchema.ts:10-11, PlayLimits.ts:37, SearchEngine.ts:16, browser.ts:2166-2170.
- The setup janitor ignores the guild's `deleteafter` and uses the global `COMMAND_DELETE_AFTER`, so `deleteafter=0` ("never") still loses user messages at 10 s: SetupSystem.ts:485, ResponseMode.ts:13-21.
- Cooldown is charged per typed spelling (`!skip` / `!s` / `/skip` do not share it) and is charged before the `@everyone` refusal, so a command that never ran still blocks the next one: CommandGate.ts:227, :234-250, :252.

### Good centralisation

- `PlayLimits.checkTrack` is the one admission gate on every enqueue path (PlayRequest, setup channel, PlayRecent/PlayLeave/PlaySelect, dashboard/playback, earlBridge), and it owns the stream-length and blank-setting handling callers used to repeat.
- `i18n.ts` owns catalog discovery, locale normalisation and fallback plus the presence check, and `commandMetadata.ts` owns the camelCase→snake_case REST mapping — both single-source, with the rest of lib only calling `translate`/`tr` and `toApiOptions`.

### Not covered

- Only `src/lib` was audited. `src/core` (Dispatcher, Queue, Command, BootstrapClient), `src/data`, `src/dashboard`, `src/events`, `src/commands` and `src/plugin` were read solely to confirm lib call sites; defects inside them are out of scope. `src/generated`, `.env`, `application.yml` and `Lavalink/` were not opened.
- No build, tests, lint or git commands were run (read-only brief), so every finding is from reading code, not from runtime evidence; tests under `tests/` were used only to confirm exported symbols.

## src/events+data+plugin+root

Read-only pass over `src/events`, `src/data`, `src/plugin`, `src/index.ts`, `src/ShardClient.ts`,
`src/types.ts` (plus `src/config.ts` where a data module depends on it). No files were changed and
nothing was built or executed; every finding below was checked by reading the cited lines and
grepping the call sites.

### Fix groups

- Make track identity one module, owned by the data layer, and import it from playlists, backfill and queue
  - `src/data/prisma.ts:5-12` — Hidden link: a second `trackKey()` lives here, returns `string | null` and gives up when neither `uri` nor `identifier+sourceName` exists, while `src/core/player/TrackIdentity.ts:10-15` returns `encoded` for the same input; `PlaylistStore` writes `Song.trackKey` with the data version, the dashboard and queue compute the key they display/compare with the core version (`src/dashboard/playlists.ts:63`) — change the identity rule (e.g. prefer `identifier` over `uri` so keys survive signed-URL expiry) and it must be done twice, and any drift means `/playlist add` stores a duplicate the queue considers the same track while remove-by-key misses rows written by the other function.
  - `src/data/prisma.ts:33-45` — Hidden link: the legacy-row decoder (JSON.parse → array-normalise → `trackKey` → first non-null) is copy-pasted in `src/data/playlists.ts:49-66`; backfill and dedupe must agree on what a legacy row is, so a fix for one malformed shape (object vs array, non-Track rows) lands in one and the other keeps mis-keying rows — the backfill then stamps a key that dedupe's parser would not have produced, changing which songs count as duplicates.
- Name node roles once and report recovery once
  - `src/events/player/NodeConnect.ts:18-23` — Hidden link: the standby predicate `!isFallbackNode(node) && configured.includes(node) && !isPrimaryNode(node, configured)` is inlined verbatim in `NodeError.ts:37-44`, `NodeReconnect.ts:16-20` and `NodeDestroy.ts:44-48`, and `NodeWatchdog` adds a fifth definition of "primary" from `config.lavalink[0].name` (`src/plugin/plugins/reconnectNodes.ts:40`) — changing what counts as standby (url-less entries, any non-primary configured node) needs five edits, and a missed copy either alerts on a standby outage or suppresses a primary one.
  - `src/events/player/NodeConnect.ts:25-48` — Hidden link: recovery reporting (`endIncident` → ready/recovered copy → logger + BotLog, plus the fallback warning) is duplicated in `NodeReconnect.ts:24-45` with a different key for the plain case (`ready` vs `reconnected`) — any change to alert routing (mention, once-per-outage dedupe, severity) has to be made in both, and the two paths already word the same transition differently.
- Give the setup row the same invalidation contract as guild rows
  - `src/data/setup.ts:11` — Hidden link: `setupCache` never expires and is only invalidated by `setSetup`/`deleteSetup` in the same process (`:47-58`), while `GuildStore` uses 30 s / 5 s TTLs explicitly because "another bot process may write the same SQLite file" (`src/data/guilds.ts:9-11`); in `BOTS_FILE` mode each bot owns a `ServerData`, so a `/setup` or channel delete handled by bot A is invisible to bot B forever — B keeps returning the old channel (or `null`) and posts now-playing outside the mock, or against a deleted channel, until restart.
- Resolve a command once per message and route on the result
  - `src/events/client/MessageCreate.ts:92-118` — Hidden link: `isSetupCommand` re-implements the prefix match, built-in alias, server mapping expansion and per-user alias lookup that `run` performs again at `:145-182`, and the two are already not equivalent — `run` applies autocorrect (`:184-195`) and `isSetupCommand` does not, so a typo'd command typed in the request channel is searched on Lavalink as a song instead of being corrected; a new resolution rule must be added in both or request-channel routing silently diverges, and every message pays up to two extra DB reads for the same key.
- One loop-mode vocabulary
  - `src/events/client/SetupButtons.ts:17` — Hidden link: the loop cycle is a local tuple here in the order `off, queue, repeat`, while `src/events/player/TrackStart.ts:337` has `off, repeat, queue`, and the dashboard carries two more copies (`src/dashboard/shardApi.ts:80`, `src/dashboard/state.ts:8`) — the setup mock's LOOP button and the /nowplaying LOOP button cycle in opposite directions, and adding or reordering a mode is four edits with no compile-time link (`Dispatcher['loop']` accepts any subset).
- Compose the stores instead of inheriting them, and shrink the flat `db` surface
  - `src/data/server.ts:37` — Needless link: `ServerData extends PermissionStore extends SetupStore extends StatsStore` (`src/data/permissions.ts:12`, `src/data/setup.ts:10`, `src/data/stats.ts:15`); the only thing each layer needs from its parent is `protected prisma`, so a permissions store is a stats store and a setup store is a permissions store — every new table group must pick a parent and inherit its whole public surface, a test of permission rules constructs the retention job's code, and the chain order is an unwritten rule.
  - `src/data/server.ts:38-60,317` — Surplus: at least 37 of the 56 public methods are one-line `return await this.<store>.<method>(...)` forwards to store fields that are also public, so every operation has two names (`db.getPlaylists` / `db.playlists.list`); the layer is a hand-extended compatibility shim, and it already froze a typo — `getPLaylist` at 14 call sites — so a caller cannot tell which form is canonical and each new store method needs a decision "also add a wrapper?".
- Distinguish lease contention from a failed write
  - `src/data/sessions.ts:46-49` — Special case: `claim` catches every error and returns `false`, the same value it returns when another bot legitimately holds the lease, and both callers read that as "someone else owns this guild" (`src/events/player/NodeConnect.ts:84-87`, `src/core/player/SessionRestorer.ts:194`) — a schema error, locked file or closed connection is therefore reported as contention: no log, no retry, and the guild's 24/7 player is never reclaimed; the comment's "retried by the next heartbeat" is true for the heartbeat, not for the rejoin path.

### Bugs

- `src/events/client/GuildDelete.ts:13-17` — leaving a guild clears only the Session, the lease and the janitor; `Setup`, `Stay`, `Dj`, `Role`, guild settings, autoplay and permission rows survive. On re-invite a stale `Setup` row sends `TrackStart` down the setup branch, where the missing channel fails `instanceof BaseGuildTextChannel` and returns before any now-playing message is sent (`src/events/player/TrackStart.ts:216-232`; `resetSetupChannel` also refuses to recreate a missing channel, `src/lib/SetupSystem.ts:414-420`), and a stale `Stay` row lets `NodeConnect.rejoin247` pull the bot into voice unasked (`src/events/player/NodeConnect.ts:73-78`).
- `src/events/player/TrackStart.ts:189-193` — recent-track recording, status refresh and announcements all sit behind `if (!guild || !channel?.isTextBased()) return;`. If the request channel was deleted or is not cached, playback history silently stops for the rest of the session: `/playrecent` has no row, nothing is logged, even though the track played.
- `src/data/playlists.ts:113-128` — remove-by-key falls through to `legacyDuplicate` for rows with `trackKey = null` and compares with the data-layer key, while the dashboard displays the core key (`src/dashboard/playlists.ts:63`). For a stored track whose `info` has neither `uri` nor `identifier+sourceName`, the two disagree (`src/data/prisma.ts:5-12` → null, `src/core/player/TrackIdentity.ts:14` → `encoded`), so removing the song the UI just showed returns `false`.

### Good centralisation

- Player events own no playback state: they call `Dispatcher`/`Queue` (`play`, `skip`, `stop`, `persist`, `setLoop`), and node-alert de-duplication is centralised in `lib/NodeStatus` (`beginIncident` / `takeReminder`), so five node events share one incident record instead of each tracking its own.
- Persistence is one Prisma client with one owner per table group (`PlaylistStore`, `GuildStore`, `SessionStore`, `UserStore`, `VoiceStore`), and `enqueueSessionWrite` (`src/data/server.ts:269-278`) serialises one guild's saves against its delete in-process — a documented invariant rather than per-call-site defence.

### Not covered

- Read-only: no build, tests or runtime; the multi-bot cache staleness and the lease-claim failure are inferred from code paths, not observed.
- Out of scope and unread: `src/core` (including `Dispatcher`, `Queue`, `SessionRestorer`), `src/lib`, `src/commands`, `src/dashboard`, `src/generated`, `locales`, prisma migrations, `tests/`, `.env`, `application.yml`, `Lavalink/`.
- Did not verify Prisma/SQLite foreign-key enforcement or Shoukaku's connect timing, so no claim is made about the discarded `await this.client.db.get()` in `src/events/client/InteractionCreate.ts:123`.


## Not covered by this pass

- `src/core/player/` beyond the seams the core audit read (~2,300 of 2,644 lines).
- `locales/` translation quality; the audits confirmed keys in code, not their translations.
- `tests/` beyond spot checks, `src/generated`, Prisma migrations, `Lavalink/`, `.env`, `application.yml`.
- Nothing was built, run or exercised: every finding is static reading. The two runtime-shaped claims
  (multi-bot cache staleness, lease-claim failure) are inferred from code paths and need a live check.

## Taking a fix

One fix group per commit, on the branch the owner names (bug fixes belong on `main`; this log sits on
`dev`). Write the regression test first and prove it fails against the old code; gate with
`tsc --noEmit`, `npm run lint`, `npm run build`, `npm test`; then tick the group off here with the hash.
Live behaviour (audio, slash registration, dashboard) still needs the smoke list in the maintenance
skill — a green suite does not prove playback.
