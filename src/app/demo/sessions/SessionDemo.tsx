'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { connectPlayer, type PlayerState } from '../../../../public/partner-sdk/v1/index.mjs';
import type { SessionsLaunch, SessionsRead, SessionsReport, SessionsVerification } from '@/lib/demo/session-types';
import s from './sessions.module.css';

const docs = 'https://console.legendsoflearning.com/docs';
const game = 'Decimal Odyssey';
const origin = 'https://player.legendsoflearning.com';
const clock = (ms?: number | null) => ms == null ? '—' :
  [Math.floor(ms / 60_000), Math.floor(ms / 1000) % 60].map(n => String(n).padStart(2, '0')).join(':');

async function request<T>(action: 'launch' | 'read' | 'verify' | 'report', signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/demo/sessions', {
    method: 'POST', cache: 'no-store', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.message || 'Demo unavailable.');
  return data;
}

function InputTest() {
  const [seconds, setSeconds] = useState(73 * 60);
  const idle = Math.min(90, seconds);
  return <section className={s.test} aria-label="Simulated playtime">
    <header><h2>Idle time test</h2><span>Simulation</span></header>
    <div className={s.axis}><label htmlFor="elapsed">Game open</label><output>{clock(seconds*1000)}</output></div>
    <input id="elapsed" type="range" min="0" max="4380" step="10" value={seconds}
      aria-valuetext={clock(seconds * 1000)} onChange={e => setSeconds(Number(e.currentTarget.value))}/>
    {([['No input',idle],['Input every minute',seconds]] as const).map(([name,value]) =>
      <div className={s.track} key={name}>
        <div><span>{name}</span><strong>{clock(value*1000)}</strong></div>
        <div className={s.bar}><i style={{width: value/4380*100+'%'}}/></div>
      </div>)}
    <footer>Active game time <span>Idle after 90 s</span></footer>
  </section>;
}

export default function SessionDemo() {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [launch, setLaunch] = useState<SessionsLaunch>();
  const [browser, setBrowser] = useState<PlayerState>();
  const [read, setRead] = useState<SessionsRead>();
  const [verification, setVerification] = useState<SessionsVerification>();
  const [report, setReport] = useState<SessionsReport>();
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState('');
  const [pending, setPending] = useState(false);
  const [warning, setWarning] = useState('');
  const [failure, setFailure] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [tab, setTab] = useState<'API'|'Browser'|'Webhook'>('API');
  const [now, setNow] = useState(0);
  const [observedAt, setObservedAt] = useState(0);
  const [selection, setSelection] = useState('');
  const started = useRef(false);

  const start = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setPending(true); setFailure('');
    try {
      const next = await request<SessionsLaunch>('launch', AbortSignal.timeout(60_000));
      setReport(undefined); setReportError(''); setRead(undefined); setSelection(''); setBrowser(undefined); setVerification(undefined);
      setWarning(''); setVerifyError(''); setTab('API'); setLaunch(next);
    } catch (e) { setFailure((e as Error).message); }
    finally { setPending(false); started.current = false; }
  }, []);

  useEffect(() => {
    const frame = iframe.current;
    if (!launch || !frame) return;
    const disconnect = connectPlayer(frame, {
      playerOrigin: origin,
      onState: data => { setBrowser(data); setWarning(''); },
      onError: () => setWarning('Browser updates unavailable.'),
    });
    frame.src = launch.joinUrl;
    return disconnect;
  }, [launch]);

  useEffect(() => {
    if (!launch) return;
    let active = true;
    let poll: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await request<SessionsRead>('read', controller.signal);
        if (!active) return;
        if (response.assignmentId !== launch?.assignmentId) throw Error('Demo changed in another tab. Reopen the game.');
        setRead(response); setFailure(''); setObservedAt(Date.now()); setNow(Date.now());
      } catch (e) { if (active) setFailure((e as Error).message); }
      finally { if (active) poll = setTimeout(refresh, 10_000); }
    }
    void refresh();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; controller.abort(); clearTimeout(poll); clearInterval(tick); };
  }, [launch]);

  async function loadReport() {
    setReporting(true); setReportError('');
    try {
      const response = await request<SessionsReport>('report', AbortSignal.timeout(25_000));
      if (response.assignmentId !== launch?.assignmentId) throw Error('Assignment changed.');
      setReport(response);
    } catch { setReportError('Report unavailable'); }
    finally { setReporting(false); }
  }

  async function verify() {
    setVerifying(true); setVerifyError(''); setVerification(undefined);
    try {
      const response = await request<SessionsVerification>('verify', AbortSignal.timeout(25_000));
      if (response.event.assignment_id !== launch?.assignmentId) throw Error('Assignment changed.');
      setVerification(response);
    } catch (e) { setVerifyError((e as Error).message); }
    finally { setVerifying(false); }
  }

  const rows = read?.entries ?? [];
  const key = selection || browser?.sessionId;
  const row = key ? rows.find(r => r.session_id === key) : rows[0];
  const offline = !!failure || (observedAt > 0 && now - observedAt > 35000);
  const useBrowser = tab === 'Browser';
  const unavailable = useBrowser ? !!warning : offline || !!row?.stale;
  const done = useBrowser ? browser?.activityCompleted : row?.activity_completed;
  const state = useBrowser ? browser?.status : row?.status;
  const status = unavailable ? 'Unknown' : done ? 'Complete' : state ?? 'Waiting';
  const progress = useBrowser ? browser?.progress : row?.progress;
  const gameDone = useBrowser ? browser?.gameCompleted : row?.game_completed;
  const stats = [
    ['Game time', clock(useBrowser ? browser?.gameplayMs : row?.gameplay_ms)],
    ['Active time', clock(useBrowser ? browser?.activeMs : row?.active_ms)],
    ['Checkpoint', progress ? progress.current+' / '+progress.maximum : '—'],
    ['Game', gameDone == null ? '—' : gameDone ? 'Complete' : 'Open'],
    ['Activity', done == null ? '—' : done ? 'Complete' : 'Open'],
  ];
  return <main className={s.root}>
    <nav className={s.nav}>
      <a href="/docs#assignment-sessions" className={s.brand}>
        <svg width="31" height="31" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#006D69"/><path fill="#BEF5D2" d="M8 7h6v13h11l-4 5H8z"/><circle cx="21" cy="11" r="4" fill="white"/>
        </svg>Legends <span>/</span> V3
      </a>
      <a href={docs+'/partner-rest-api#assignment-sessions'} target="_blank" rel="noreferrer">API guide ↗</a>
      <a href={docs+'/examples/partner-api.zip'}>Download kit ↓</a>
    </nav>
    <div className={s.wrap}>
      <header className={s.title}><h1>Game sessions</h1>
        {launch ? <button disabled={pending || verifying || reporting} onClick={start}>{pending ? 'Opening…' : 'Reopen game'}</button> : <span>Demo learner</span>}
      </header>
      {failure && <div className={s.error} role="alert">{failure}</div>}
      {!launch ? <div className={s.landing}>
        <div className={s.cover}>
          <Image priority unoptimized src="https://releases-cdn.legendsoflearning.com/legends/image/upload/qype9uv7l3uvzemdh6li" alt="Decimal Odyssey game cover" height={1024} width={1024}/>
          <div className={s.playBar}><div><h2>{game}</h2><span>Grades 3–5</span></div>
            <button disabled={pending} onClick={start}>{pending ? 'Opening…' : '▶ Play game'}</button>
          </div>
        </div>
        <InputTest/>
      </div> : <div className={s.live}>
        <div className={s.game}>
          <iframe title={game} ref={iframe} allow="autoplay; fullscreen; gamepad" allowFullScreen referrerPolicy="no-referrer"/>
        </div>
        <section className={s.panel}>
          <header><h2>{game}</h2><b data-unknown={unavailable}>{status}</b></header>
          <div className={s.tabs} role="group" aria-label="Session data">
            {(['API','Browser','Webhook'] as const).map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}
          </div>
          {tab === 'Webhook' ? <div className={s.webhook}>
            <strong>Local signature test</strong>
            <p>Signs the latest API snapshot, then verifies it with the Node SDK. No external delivery.</p>
            <button disabled={!rows.length || verifying || pending || offline} onClick={verify}>{verifying?'Checking…':'Verify sample'}</button>
            {verifyError && <div role="alert">{verifyError}</div>}
            {verification?.verified && <><b>✓ Signature verified</b><pre>{JSON.stringify(verification.event,null,2)}</pre></>}
            <a target="_blank" rel="noreferrer" href={docs+'/partner-rest-api#session-webhooks'}>Webhook setup ↗</a>
          </div> : <>
            {useBrowser && warning && <div className={s.error} role="alert">{warning}</div>}
            {!useBrowser && rows.length>1 && <select aria-label="Player load" value={selection} onChange={e=>setSelection(e.target.value)}>
              <option value="">Current load</option>{rows.map(r=><option key={r.session_id} value={r.session_id}>{r.session_id.slice(0,8)} · {r.stale?'stale':r.status}</option>)}
            </select>}
            <dl className={s.stats}>{stats.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {!useBrowser && <div className={s.report}><button disabled={reporting || pending} onClick={loadReport}>{reporting?'Loading…':report?'Refresh report':'Load report'}</button>
              <strong>{reportError || (report ? report.reportedPlaytimeSec == null?'No saved time':clock(report.reportedPlaytimeSec*1000) : '')}</strong></div>}
            <details className={s.raw}><summary>{useBrowser?'Browser event':'API response'}</summary>
              <code>{useBrowser?'connectPlayer · v1':'GET /assignments/'+launch.assignmentId+'/sessions'}</code>
              <pre>{JSON.stringify(useBrowser ? browser ?? null : rows,null,2)}</pre>
            </details>
            <footer>{useBrowser?'Player SDK v1':'V3 · 10 s polling'}<span>{useBrowser ? browser && '№ '+browser.sequence : row && '№ '+row.sequence}</span></footer>
          </>}
        </section>
      </div>}
      <div className={s.links}>
        <a href="https://api.legendsoflearning.com/api/v3/docs/swagger-ui" target="_blank" rel="noreferrer">Swagger ↗</a>
        <a href="https://api.legendsoflearning.com/api/v3/docs/openapi" target="_blank" rel="noreferrer">OpenAPI ↗</a>
        <a href={docs+'/player-sdk'} target="_blank" rel="noreferrer">SDKs ↗</a>
        <a href="https://github.com/LegendsOfLearning/rest-api-showcase/tree/main/src/app/demo/sessions" target="_blank" rel="noreferrer">Source ↗</a>
      </div>
    </div>
  </main>;
}
