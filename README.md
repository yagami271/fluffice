# Fluffice

**A plush office on your second screen that shows which Claude Code session needs you.**

[![Fluffice in 30 seconds](docs/demo.webp)](https://cdn.jsdelivr.net/gh/yagami271/fluffice@main/docs/demo.mp4)

[Watch it with sound](https://cdn.jsdelivr.net/gh/yagami271/fluffice@main/docs/demo.mp4) · [Lire en français](README.fr.md)

When several Claude Code sessions run at once, it is easy to lose track of which one has finished and which one is stuck. Fluffice turns each session into a little colleague. The ones that work stay quietly at their desk. The ones that need you walk up to the front and hold a sign.

## Install

You need [Claude Code](https://code.claude.com) and Node.js 20 or later.

**Try it once**

```bash
npx github:yagami271/fluffice
```

**Keep it, as a Claude Code plugin**

```bash
claude plugin marketplace add yagami271/fluffice && claude plugin install fluffice@fluffice
```

The office then starts with your next Claude Code session, and opens in your browser the first time. After that, type `/fluffice:open` to see it and `/fluffice:stop` to close it. To update, run `claude plugin update fluffice@fluffice`.

There is nothing to configure. Put the page on a spare screen and make it full screen.

## What you see

| Session | In the office |
| --- | --- |
| Working | At its desk, lamp on, almost still |
| Done | Walks to the rug with a green sign |
| Needs your OK, or has a question | Walks even closer with a yellow sign, and waves |
| Seen, less than 2 hours ago | Back at its desk, lamp off |
| Idle for longer | Asleep on the shelf |

- **Color and pattern are the project, the accessory is the session.** A session keeps its look for its whole life, and sessions of one project sit side by side.
- **Names come from Claude Code.** Fluffice uses the title Claude Code already gives each session, or yours if you renamed it.
- **Only what needs you moves.** Working sessions stay calm on purpose, so your eye goes to the right place.
- **Hover to read, click to answer.** The bubble shows what the session last said: the summary the desktop app writes after each turn, and the start of the answer. A click opens its card: *Reply in Claude* opens that session in the desktop app, and *Seen* sends a finished one to rest.
- **Answering is enough.** As soon as a session goes back to work, so does its character.
- **The room follows your day**, from morning light to desk lamps at night.

### With many sessions

The scene keeps the same size with 9 sessions or 200. At most five characters stand in front, requests first, and the next in line moves up when you handle one. Past nine working sessions, desks are shared by project. Older sleepers go in the toy chest.

### Sound

Sound is off until you click *Sound off*, because browsers require a click. Each project has its own note, so you learn to recognize it without looking. Only two sounds are alerts: three rising notes when a session is done, and a knock at the door when it needs you. All sounds are made in the page, there are no audio files. The volume is halved between 10 pm and 8 am.

## Privacy

- Fluffice runs on your machine and listens on `127.0.0.1` only. It sends nothing anywhere, and the page loads nothing from the internet.
- It reads the session files in `~/.claude/sessions`, the files the desktop app keeps for each session, and the end of each transcript to find the title and the last answer of Claude. What you wrote is never read, and nothing is stored. Set `FLUFFICE_NO_SUMMARY=1` to keep every word of your sessions off the page.
- Websites you visit cannot read it. Other accounts of the same computer can see your project names and session titles, so avoid it on a shared machine.
- It remembers looks, desks and what you have seen in `~/.fluffice/memory.json`.

## Options

| Command | |
| --- | --- |
| `fluffice --no-open` | Start without opening the browser |
| `fluffice --background` | Start in the background, if not already running |
| `fluffice --stop` | Stop the office running in the background |
| `PORT=4800 fluffice` | Use another port |

With `npx`, write `npx github:yagami271/fluffice --no-open`.

In the address bar, `?demo=1` shows sample sessions, `?lang=en` or `?lang=fr` picks the language, and `?hour=22` sets the time of day.

## Good to know

- The session files are internal to Claude Code and not documented. An update can change them, in which case Fluffice will need one too.
- It covers sessions from the terminal and from the desktop app on this machine, not cloud sessions. The desktop app stops a session soon after its turn: Fluffice then reads the app's own files, so the session stays in the office until you archive it, or for 7 days.
- A terminal session cannot be answered from the page: answer it in its terminal.
- It is built and used on macOS, and also used on Windows. Linux should work but has not been tested.

## Contributing

There is no build step and no dependency to install.

```bash
git clone https://github.com/yagami271/fluffice.git
cd fluffice
npm run dev
npm test
```

| File | Role |
| --- | --- |
| `server.mjs` | Reads the sessions and streams them to the page |
| `public/js/assign.js` | Who looks like what and stands where |
| `public/js/main.js` | Staging, text and interaction |
| `public/js/room.js`, `creature.js` | The room and its inhabitants |
| `public/js/sound.js` | Sounds |
| `public/js/i18n.js` | English and French. New languages are welcome |

## License

[MIT](LICENSE). It ships [three.js](https://threejs.org) (MIT) and [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (SIL Open Font License).

Fluffice is an independent project. It is not affiliated with or endorsed by Anthropic.
