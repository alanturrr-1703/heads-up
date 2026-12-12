# Heads Up

It reads your calendar and tells you when to leave, and why.

![Heads Up showing a sample day](docs/screenshot.png)

The screen shows one answer: how long until you leave. Under it:

- alerts for that trip, coloured light yellow (worth knowing), orange (important) or red (critical)
- up to three things to do, in order
- one button that opens directions
- the route on a map, and Pip, a small creature dressed for today's weather

Closures, tolls, weather at the venue, parking and your other stops stay folded until you open them.
Every alert links to its source. An alert with no source is dropped.

Built at the Seattle Claude Community x Tavily Build Day, December 12, 2026.

## Run it

```
npm install
npm start
```

`npm start` builds the screen, then serves it at http://127.0.0.1:4173. Allow location and calendar access when asked.

Pick your calendar with "Connect calendar": the Mac Calendar app, or a calendar connected to your Claude Code.

You need:

- Node 22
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

Code works out distances, what is on the route, tolls, leave-by times and clashes between events.
Claude judges what matters and writes it in plain words.

## Privacy

With Mac Calendar, event titles stay on your machine. The place and time of an event go to the map services, Tavily and Claude.
With the Claude Code calendar, Claude reads the events, titles included.

## Limits

- Drive times do not include live traffic.
- Web search results can be out of date. Open the source before you rely on one.
- Parking lots show their size, not free spaces.
- The Mac Calendar reader needs macOS. The Claude Code option needs a calendar connector there; we have not tested it with one connected.
- Map tiles come from Stadia Maps, free on 127.0.0.1 and localhost only. A hosted copy needs a Stadia key.
- OSRM, OpenStreetMap geocoding and Open-Meteo are free public services with usage limits, meant for a demo.
