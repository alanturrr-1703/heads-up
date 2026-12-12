# Heads Up

It reads your calendar and tells you when to leave, and why.

![Heads Up showing a sample day](docs/screenshot.png)

For each place on your calendar in the next 48 hours:

- when to leave from where you are
- weather, air quality and daylight when you arrive
- lane closures and collisions on your route
- toll roads on your route
- events and parking news near the place
- where to park, how to go without a car, what to bring

Every reason links to the source that proves it. A claim with no source is dropped.

Built at the Seattle Claude Community x Tavily Build Day, December 12, 2026.

## Run it

```
npm install
npm start
```

Open http://127.0.0.1:4173. Allow location and calendar access when asked.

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

Code works out distances, what is on the route, tolls, leave-by times and clashes between events.
Claude judges what matters and writes it in plain words.

## Privacy

Event titles stay on your machine. The place and time of an event go to the map services, Tavily and Claude.

## Limits

- Drive times do not include live traffic.
- Web search results can be out of date. Open the source before you rely on one.
- Parking lots show their size, not free spaces.
- The calendar reader is Mac only. Other users would need a calendar sign-in, which is not built.
- OSRM, OpenStreetMap geocoding and Open-Meteo are free public services with usage limits, meant for a demo.
