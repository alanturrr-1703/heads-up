import { Button } from '@openuidev/react-ui';
import { useEffect, useRef, useState } from 'react';
import './key.css';

async function call(method, body) {
  const response = await fetch('/api/key', { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

/** Header button plus a dialog to add or remove a Claude API key. The key is never read back. */
export function ClaudeKey() {
  const dialog = useRef(null);
  const [usingKey, setUsingKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    call('GET').then(data => setUsingKey(data.usingKey), () => {});
  }, []);

  const run = async (method, body, form) => {
    setBusy(true);
    setError('');
    try {
      setUsingKey((await call(method, body)).usingKey);
      form?.reset();
    } catch (failure) {
      setError(failure.message || 'That did not work. Try again.');
    }
    setBusy(false);
  };

  return <>
    <button type="button" className="source" onClick={() => { setError(''); dialog.current.showModal(); }}>
      {usingKey ? 'Claude: API key' : 'Add Claude key'}
    </button>
    <dialog ref={dialog} className="keybox" aria-labelledby="keybox-title">
      <h2 id="keybox-title">Claude API key</h2>
      <p role="status"><strong>{usingKey ? 'Using your API key.' : 'Using the Claude Code sign-in on this Mac.'}</strong></p>
      <ol>
        <li><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">Create a key</a>.</li>
        <li>Paste it here.</li>
        <li>Press Save.</li>
      </ol>
      <form onSubmit={event => { event.preventDefault(); run('POST', { key: new FormData(event.target).get('key') }, event.target); }}>
        <label>API key<input name="key" type="password" placeholder="sk-ant-..." autoComplete="off" spellCheck="false" maxLength="320" required /></label>
        <Button type="submit" variant="primary" size="large" disabled={busy}>{busy ? 'Checking the key' : 'Save key'}</Button>
      </form>
      {error && <p role="alert" className="clash">{error}</p>}
      <div className="keybox-foot">
        {usingKey && <button type="button" className="source" disabled={busy} onClick={() => run('DELETE')}>Remove key</button>}
        <button type="button" className="source" onClick={() => dialog.current.close()}>Close</button>
      </div>
    </dialog>
  </>;
}
