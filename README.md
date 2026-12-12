# Heads Up

It reads your calendar and tells you when to leave, and why.

![Heads Up showing a sample day](docs/screenshot.png)

[Watch the 82 second demo video](docs/demo.mp4)

The screen shows one answer: how long until you leave. Under it:

- alerts for that trip, coloured light yellow (worth knowing), orange (important) or red (critical)
- up to three things to do, in order
- one button that opens Google Maps directions
- the route on a map, and Pip, a 3D weather pet dressed for today's forecast

Closures, tolls, weather at the venue, parking and your other stops stay folded until you open them.
Each alert from a feed names its source: tap it to open the page or see the spot on the map. The app drops any Claude alert that cites no real feed item. A clash between two of your events has no source, because code works it out from your calendar.

It reads the next 48 hours of your calendar and checks up to four places around Seattle. It skips video and phone calls.

Hackathon summary and demo script: [docs/SUBMISSION.md](docs/SUBMISSION.md).

Built at the Seattle Claude Community x Tavily Build Day, December 12, 2026.

## Run it

```
npm install
npm start
```

To use a Claude API key, press "Add Claude key" at the top of the screen. It is saved in `.env` on your machine.

`npm start` builds the screen, then serves it at http://127.0.0.1:4173. Allow location and calendar access when asked. `npm test` runs the tests.

Pick your calendar with "Connect calendar": the Mac Calendar app, or a Google Calendar connected to your Claude Code.

You need:

- Node 22.12 or newer
- macOS with Xcode command line tools, for the calendar reader. Without it, use "Show a sample day".
- Claude Code installed and signed in, or `ANTHROPIC_API_KEY` in `.env`
- a Tavily key: `TAVILY_API_KEY` in `.env`, or `tvly login`

Optional in `.env`: `HOME_ADDRESS` (used when the browser shares no location).

## How it works

| Data | Source |
|---|---|
| Highway alerts | WSDOT |
| Street closures | Seattle DOT |
| Collisions | Seattle Fire 911, road collisions only |
| Bus alerts | King County Metro |
| Weather and warnings | National Weather Service |
| Air quality and sunset | Open-Meteo |
| Events and parking news | Tavily search |
| Parking lots | Seattle licensed lots |
| Routing and addresses | OSRM and OpenStreetMap |
| Map tiles | Stadia Maps |

The screen is React with [OpenUI](https://github.com/thesysdev/openui) components.

Code works out distances, what is on the route, tolls, drive time and clashes between events.
Claude Opus 5.5 judges what matters, picks the spare minutes and writes it in plain words.
Code then subtracts drive time and spare minutes from your arrival time to get the leave time.

The app calls the Claude API when `ANTHROPIC_API_KEY` is set, and the Claude Code CLI with tools turned off otherwise.
Tavily searches for events today, parking news from the past week, and each venue on your day.

## Privacy

With Mac Calendar, event titles stay on your machine. The place and time of an event go to the map and weather services, Tavily and Claude.
Your starting point (browser location or `HOME_ADDRESS`) goes to the map and weather services. With no browser location, Claude also gets the home address text.
With the Claude Code calendar, Claude reads the events, titles included.

## Limits

- Drive times do not include live traffic.
- The app covers the Seattle area only.
- Code checks that a cited item exists, not that Claude summarised it right. Steps and parking tips get no source check.
- Web search results can be out of date. Open the source before you rely on one.
- Parking lots show their size, not free spaces.
- The Mac Calendar reader needs macOS. The Claude Code option needs a calendar connector there; we have not tested it with one connected.
- Map tiles come from Stadia Maps, free on 127.0.0.1 and localhost only. A hosted copy needs a Stadia key.
- OSRM, OpenStreetMap geocoding and Open-Meteo are free public services with usage limits, meant for a demo.
