import { useEffect, useRef, useState } from 'react';
import { mountPip } from './pip3d.js';
import { LINES, firstRain, moodFor, rainLine } from './pet.js';

const today = date => new Date(date).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles' });

function Drawing({ mood }) {
  const bundled = mood === 'snow' || mood === 'cold' || mood === 'wind';
  return <svg viewBox="0 0 120 120" className={`pip ${mood}`} role="img" aria-label={`Pip, dressed for ${mood} weather`}>
    {mood === 'sunny' && <circle className="sun" cx="96" cy="24" r="14" />}
    {mood === 'cloudy' && <path className="cloud" d="M72 30a12 12 0 0 1 4-23 15 15 0 0 1 28 4 10 10 0 0 1 0 19z" />}
    <g className="body">
      <ellipse className="foot" cx="46" cy="108" rx="10" ry="5" />
      <ellipse className="foot" cx="74" cy="108" rx="10" ry="5" />
      <path className="skin" d="M60 36c24 0 36 18 36 40s-14 32-36 32-36-10-36-32 12-40 36-40z" />
      <path className="skin" d="M38 46l-6-16 18 9zM82 46l6-16-18 9z" />
      <ellipse className="belly" cx="60" cy="88" rx="22" ry="17" />
      <circle className="eye" cx="48" cy="68" r="4.5" />
      <circle className="eye" cx="72" cy="68" r="4.5" />
      <path className="beak" d="M54 75h12l-6 8z" />
      {mood === 'sunny' && <g className="shades"><rect x="37" y="61" width="20" height="13" rx="5" /><rect x="63" y="61" width="20" height="13" rx="5" /><path d="M57 65h6" /></g>}
      {bundled && <g className="wool">
        <path d="M36 47c4-18 44-18 48 0z" />
        <circle cx="60" cy="29" r="6" />
        <path d="M30 84c18 9 42 9 60 0v10c-18 9-42 9-60 0z" />
        <path d={mood === 'wind' ? 'M84 92l26-6-2 10-22 6z' : 'M76 94l8 18h-10l-6-16z'} />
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

function Pip({ mood }) {
  const canvas = useRef(null);
  const [pose, setPose] = useState(null);
  useEffect(() => mountPip(canvas.current, mood, setPose), [mood]);
  const label = `Pip, dressed for ${mood} weather`;
  return <>
    {!pose && <Drawing mood={mood} />}
    <canvas ref={canvas} hidden={!pose} className="pip"
      {...(pose === 'live'
        ? { role: 'button', tabIndex: 0, 'aria-label': `${label}. Make Pip hop`, style: { cursor: 'pointer' } }
        : { role: 'img', 'aria-label': label })} />
  </>;
}

/** Pip dresses for the rest of today. "?pet=rain" previews another outfit and says so. */
export function Pet({ items }) {
  const preview = new URLSearchParams(location.search).get('pet');
  const hours = (items ?? []).filter(i => i.kind === 'weather' && i.id.startsWith('wx-') && today(i.updated) === today(Date.now()));
  const mood = LINES[preview] ? preview : moodFor(hours);
  if (!mood) return null;
  const wet = mood === 'rain' && !preview && firstRain(hours);
  const line = wet ? rainLine(Number(new Date(wet.updated).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }))) : LINES[mood];
  return <figure className="pet">
    <Pip key={mood} mood={mood} />
    <figcaption>{line}{LINES[preview] ? ' (preview)' : ''}</figcaption>
  </figure>;
}
