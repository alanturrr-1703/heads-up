import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './drag.css';
import { mountPip } from './pip3d.js';
import { LINES, clampTo, firstRain, jackets, moodFor, outfitFor, rainLine, shirts } from './pet.js';

const today = date => new Date(date).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' });

function Drawing({ mood, label, kind, layer }) {
  const bundled = mood === 'snow' || mood === 'cold' || (!kind && mood === 'wind');
  return <svg viewBox="0 0 120 120" className={`pip ${mood}`} role="img" aria-label={label}>
    {mood === 'sunny' && <circle className="sun" cx="96" cy="24" r="14" />}
    {mood === 'cloudy' && <path className="cloud" d="M72 30a12 12 0 0 1 4-23 15 15 0 0 1 28 4 10 10 0 0 1 0 19z" />}
    <g className="body">
      <ellipse className="foot" cx="46" cy="108" rx="10" ry="5" />
      <ellipse className="foot" cx="74" cy="108" rx="10" ry="5" />
      <path className="skin" d="M60 36c24 0 36 18 36 40s-14 32-36 32-36-10-36-32 12-40 36-40z" />
      <path className="skin" d="M38 46l-6-16 18 9zM82 46l6-16-18 9z" />
      <ellipse className="belly" cx="60" cy="88" rx="22" ry="17" />
      {kind && <g>
        <path fill={shirts[kind].color}
          d="M24 82q36 6 72 0c-2 18-15 26-36 26S26 100 24 82" />
        {layer !== 'none' && <path fill={jackets[layer]}
          d="M24 82l17 2 8 23Q26 104 24 82M96 82l-17 2-8 23q23-3 25-25" />}
        {kind === 'smart' && <path fill="var(--pip-wool)" d="M47 85l26 11V85L47 96z" />}
        {kind === 'night' && <path fill="var(--pip-sun)" d="M60 85l3 7h8l-6 5 2 7-7-4-7 4 2-7-6-5h8z" />}
        {kind === 'game' && <path fill="var(--pip-belly)" d="M53 88h14v4l-7 11h-5l7-11h-9z" />}
        {kind === 'active' && <path fill="var(--pip-wool)" d="M30 51q30-8 60 0l3 7q-33-8-66 0z" />}
        {kind === 'travel' && <path stroke="var(--pip-beak)" strokeWidth="6" d="M45 84l6 20m24-20-6 20" />}
        {kind === 'casual' && <path stroke="var(--pip-belly)" strokeWidth="3" d="M44 91h32m-29 7h26" />}
      </g>}
      <circle className="eye" cx="48" cy="68" r="4.5" />
      <circle className="eye" cx="72" cy="68" r="4.5" />
      <path className="beak" d="M54 75h12l-6 8z" />
      {mood === 'sunny' && <g className="shades"><rect x="37" y="61" width="20" height="13" rx="5" /><rect x="63" y="61" width="20" height="13" rx="5" /><path d="M57 65h6" /></g>}
      {bundled && <g className="wool">
        <path d="M36 47c4-18 44-18 48 0z" />
        <circle cx="60" cy="29" r="6" />
        {!kind && <path d="M30 84c18 9 42 9 60 0v10c-18 9-42 9-60 0z" />}
        {!kind && <path d={mood === 'wind' ? 'M84 92l26-6-2 10-22 6z' : 'M76 94l8 18h-10l-6-16z'} />}
      </g>}
    </g>
    {mood === 'rain' && <>
      <g className="umbrella"><path d="M14 40a46 34 0 0 1 92 0c-8-6-16-6-23 0-8-6-15-6-23 0-8-6-15-6-23 0-8-6-15-6-23 0z" /><path className="handle" d="M99 38v44a6 6 0 0 1-12 0" /></g>
      <g className="drops"><path d="M10 62v8M18 82v8M104 58v8M110 80v8" /></g>
    </>}
    {mood === 'snow' && <g className="flakes"><circle cx="14" cy="28" r="3" /><circle cx="104" cy="40" r="3" /><circle cx="18" cy="70" r="3" /><circle cx="108" cy="78" r="3" /><circle cx="92" cy="14" r="3" /></g>}
    {mood === 'wind' && <path className="gust" d="M6 40h28M2 56h18M8 72h14M96 26h18" />}
    {mood === 'fog' && <path className="mist" d="M8 56h60M44 72h68M12 92h52" />}
  </svg>;
}

function Pip({ mood, kind, layer }) {
  const canvas = useRef(null);
  const [pose, setPose] = useState(null);
  useEffect(() => mountPip(canvas.current, mood, kind, layer, setPose), [mood, kind, layer]);
  const label = kind ? 'Pip, dressed for this trip' : `Pip, dressed for ${mood} weather`;
  return <>
    {!pose && <Drawing mood={mood} label={label} kind={kind} layer={layer} />}
    <canvas ref={canvas} hidden={!pose} className="pip"
      {...(pose === 'live'
        ? { role: 'button', tabIndex: 0, 'aria-label': `${label}. Press to hop, arrow keys to move` }
        : { role: 'img', 'aria-label': label })} />
  </>;
}

const STORE = 'pip-at';
const ARROWS = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };
const saved = () => {
  try {
    const at = JSON.parse(localStorage.getItem(STORE));
    return Number.isFinite(at?.x) && Number.isFinite(at?.y) ? at : null;
  } catch {
    return null;
  }
};

/** Drag Pip anywhere on the page; it stays there after a reload. */
function useDrag(line) {
  const node = useRef(null);
  const [at, setAt] = useState(saved);
  const [state, setState] = useState('');
  const [tilt, setTilt] = useState(0);

  const place = (x, y) => {
    const box = node.current;
    if (!box) return;
    const next = { x: clampTo(x, box.offsetWidth, window.innerWidth), y: clampTo(y, box.offsetHeight, window.innerHeight) };
    setAt(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  };

  // A longer caption at the next stop can push a dragged Pip below the window.
  useLayoutEffect(() => {
    const keepInside = () => {
      const box = node.current;
      if (box && saved()) place(box.offsetLeft, box.offsetTop);
    };
    keepInside();
    window.addEventListener('resize', keepInside);
    return () => window.removeEventListener('resize', keepInside);
  }, [line]);

  const onPointerDown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    const box = node.current.getBoundingClientRect();
    const grab = { x: event.clientX - box.left, y: event.clientY - box.top };
    const start = { x: event.clientX, y: event.clientY };
    let last = event.clientX;
    let moved = false;
    const move = e => {
      // A few pixels of wobble is still a click, which makes Pip hop.
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      moved = true;
      setState('dragging');
      setTilt(Math.max(-24, Math.min(24, (last - e.clientX) * 2)));
      last = e.clientX;
      place(e.clientX - grab.x, e.clientY - grab.y);
    };
    const drop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
      setTilt(0);
      if (moved) {
        setState('landed');
        setTimeout(() => setState(''), 450);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  };

  const onKeyDown = event => {
    const step = ARROWS[event.key];
    if (!step) return;
    event.preventDefault();
    place(node.current.offsetLeft + step[0], node.current.offsetTop + step[1]);
  };

  const style = { '--tilt': `${tilt}deg`, ...(at && { left: at.x, top: at.y, right: 'auto', bottom: 'auto' }) };
  return { ref: node, style, onPointerDown, onKeyDown, className: `pet movable ${state}${at ? ' placed' : ''}` };
}

function dailyOutfit(items) {
  const hours = (items ?? []).filter(i => i.kind === 'weather' && i.id.startsWith('wx-') && today(i.updated) === today(Date.now()));
  const mood = moodFor(hours);
  const wet = mood === 'rain' && firstRain(hours);
  const line = wet ? rainLine(Number(new Date(wet.updated).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }))) : LINES[mood];
  return { mood, line };
}

const PHONE = matchMedia('(max-width: 860px)');

function usePhone() {
  const [phone, setPhone] = useState(PHONE.matches);
  useEffect(() => {
    const change = () => setPhone(PHONE.matches);
    PHONE.addEventListener('change', change);
    return () => PHONE.removeEventListener('change', change);
  }, []);
  return phone;
}

/** With no focused trip, Pip dresses for the rest of today. "?pet=rain" previews another outfit and says so. */
export function Pet({ items, trip, note }) {
  const preview = new URLSearchParams(location.search).get('pet');
  const { mood, kind, layer, line } = Object.hasOwn(LINES, preview)
    ? { mood: preview, line: `${LINES[preview]} (preview)` }
    : outfitFor(trip) ?? dailyOutfit(items);
  const drag = useDrag(line);
  const phone = usePhone();
  if (!mood) return null;
  const figure = <figure {...drag}>
    <Pip key={`${mood}-${kind}-${layer}`} mood={mood} kind={kind} layer={layer} />
    <figcaption aria-live="polite">{line}</figcaption>
    {note && <p className="pet-note" data-level={note.level}><strong>{{ 1: 'Worth knowing', 2: 'Important', 3: 'Critical' }[note.level]}.</strong> {note.text}</p>}
  </figure>;
  // A phone has no spare corner: Pip sits in the page until you drag it. On a wide screen it floats.
  return phone ? figure : createPortal(figure, document.body);
}
