# Heads Up

**Pitch:** Heads Up reads your calendar and tells you when to leave, and why.

## Problem

You see where to be and when on your calendar, but not when to leave. Closures, collisions, bus alerts, weather, parking and arena nights each sit on a different site. So you find the closed street when you are sitting in front of it.

## What it does

- Reads the next 48 hours of your calendar and checks up to four places around Seattle.
- Shows one big answer: how long until you leave, with the drive time.
- Lists alerts for the trip in light yellow (worth knowing), orange (important) or red (critical), and flags two events that collide.
- Gives up to three things to do and a button that opens Google Maps directions.
- Keeps tolls, closures, venue weather, parking and other stops folded until you open them. Pip, a 3D weather pet, dresses for the day.

## How it uses Claude

- Claude Opus 5.5 gets each stop's place, arrival time, drive time and nearby feed items. It returns a fixed JSON shape: alerts with a seriousness level and the ids of the items behind them, up to three steps, spare minutes, parking, transit and what to bring.
- It also writes the "Around town" points and answers "Check another place".
- Code checks the work. It drops any alert that cites no real feed item and marks a severe National Weather Service alert critical. Code computes drive time, tolls, the leave time and clashes.
- The app calls the Claude API when an API key is set, and the Claude Code CLI with tools turned off otherwise, so text from a public feed cannot make Claude act.
- We built it with Claude Code.

## How it uses Tavily

- Tavily search covers what our city feeds leave out: events and parking news.
- Searches: Seattle events today, parking and street closures from the past week, each stop's venue plus the date, and any place you type.
- Code keeps results that mention Seattle and gives each an id and a link. We tell Claude to use one only if it fits the trip, and the alert names the site it came from.

## Who would pay, and how we would reach them

This is our guess. We have no users or revenue yet.

- First buyers: people whose day is a chain of appointments across town, such as cleaners, tutors, in-home carers and contractors. A late arrival costs them, and the clash check fits their day.
- Go to market: a free personal version for solo workers in Seattle, then a paid team plan once we know which alerts change what they do.
- A second path: venues send ticket holders a heads up.
- Before charging we need paid map, routing and traffic services, Google and Outlook sign-in, and a phone version.

## 2-minute demo

**Before your turn:** run `npm start`, open http://127.0.0.1:4173, allow location and calendar, and wait for the answer (up to a minute). Leave the tab open.

- Calendar empty ("Nothing to leave for."): click **Show a sample day**.
- Real event titles should stay off the projector: click **Connect calendar**, then **Show a sample day**.

**1. (0:00) Point at the big number.**
"You put places on your calendar, then guess when to leave. Heads Up reads this day, routes the drive and gives one answer: how long you have."

**2. (0:20) Click the source name under the top alert.** It opens the page or jumps to the spot on the map.
"Heads Up pulls highway, city, 911, bus, weather and parking data. Claude reads what sits on the route and near the venue, picks what matters and rates it yellow, orange or red. Our code throws out any alert that cannot point to a real item, so you can tap and check it."

**3. (0:50) Open Other stops and click the second one.**
"City feeds do not list shows or games. For each stop we ask Tavily about the venue and the date, and Claude cites the pages that fit. If one event ends too late to reach the next, a red alert says so."
No "Other stops"? Open **Check another place**, click **Check trip**, and give step 4 while it runs (about 15 seconds).

**4. (1:20) Open On the way, then When you get there.**
"Here are tolls, closures and crashes on the route. At the other end: weather and daylight for the hour you arrive, what to bring, where to park and the bus option. It stays folded, so the first screen stays simple."

**5. (1:45) Click Pip.** It hops.
"Pip dresses for today's forecast. We built Heads Up today with Claude Code, Claude and Tavily."

## Likely judge questions

1. **Do you use live traffic?** No: drive time assumes open roads, we add feed closures, collisions and spare minutes, and "Open directions" sends you to Google Maps.
2. **Can Claude still be wrong?** Yes: code proves a cited item exists, not that Claude read it right, and steps and parking tips get no source check.
3. **Who can run it today?** A Mac user in the Seattle area with a Claude plan (through Claude Code) or an API key, plus a Tavily key; there is no hosted or phone version.
4. **What happens to my calendar?** With Mac Calendar, titles stay on your machine while places, times and your starting point go to outside services; with the Claude Code calendar, Claude reads titles too.
5. **Will it scale as built?** No: routing, address lookup, air quality and map tiles use free public map and data services with limits meant for a demo.
