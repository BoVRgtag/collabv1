// Full Multi-DAW prototype client
const WS_URL = 'ws://localhost:8080';
const API_BASE = 'http://localhost:8080';

let ws, clientId;
let currentRoom = 'default';
const peersDiv = document.getElementById('peers');
const sampleListDiv = document.getElementById('sample-list');

// Tone setup
Tone.Transport.bpm.value = 120;
const tracks = []; // will hold per-track synths/players and patterns

const NUM_TRACKS = 4;
const STEPS = 16;

function createTrack(i) {
  const sampler = new Tone.Sampler().toDestination();
  const gain = new Tone.Gain(0.9).toDestination();
  sampler.connect(gain);
  return {
    id: 'track' + i,
    name: 'Track ' + (i+1),
    sampler,
    gain,
    pattern: new Array(STEPS).fill(false),
    volume: 0.9,
    pan: 0
  };
}

for (let i=0;i<NUM_TRACKS;i++) tracks.push(createTrack(i));

// build UI
const tracksContainer = document.getElementById('tracks');
function renderTracks() {
  tracksContainer.innerHTML = '';
  tracks.forEach((t, ti) => {
    const div = document.createElement('div');
    div.className = 'track';
    const label = document.createElement('div');
    label.textContent = t.name;
    label.style.width='80px';
    const stepsEl = document.createElement('div');
    stepsEl.className='steps';
    for (let s=0;s<STEPS;s++){
      const step = document.createElement('div');
      step.className='step';
      step.textContent = s+1;
      step.dataset.track = ti;
      step.dataset.step = s;
      step.addEventListener('click', () => {
        t.pattern[s] = !t.pattern[s];
        renderTracks();
        sendSync({ action:'toggle', track:ti, step:s, value:t.pattern[s] });
      });
      if (t.pattern[s]) step.classList.add('on');
      stepsEl.appendChild(step);
    }
    div.appendChild(label);
    div.appendChild(stepsEl);
    tracksContainer.appendChild(div);
  });
}
renderTracks();

// scheduler
let step = 0;
Tone.Transport.scheduleRepeat((time) => {
  tracks.forEach((t,ti)=>{
    if (t.pattern[step]) {
      // default to C3 for sampler trigger
      try { t.sampler.triggerAttackRelease('C3','8n', time); } catch(e){}
    }
  });
  highlightStep(step);
  step = (step+1)%STEPS;
}, '16n');

function highlightStep(i) {
  document.querySelectorAll('.steps').forEach((el)=>{
    Array.from(el.children).forEach((child, idx)=>{
      child.style.opacity = (idx===i ? '1' : '0.6');
    });
  });
}

// transport controls
document.getElementById('play-btn').addEventListener('click', async ()=>{
  await Tone.start();
  Tone.Transport.start();
  sendSync({ action:'play' });
});
document.getElementById('stop-btn').addEventListener('click', ()=>{
  Tone.Transport.stop();
  sendSync({ action:'stop' });
});
document.getElementById('bpm').addEventListener('change', (e)=>{
  Tone.Transport.bpm.value = Number(e.target.value);
  sendSync({ action:'bpm', value: Number(e.target.value) });
});

// sample upload
document.getElementById('upload-sample').addEventListener('click', async ()=>{
  const file = document.getElementById('sample-file').files[0];
  if (!file) return alert('pick a file');
  const fd = new FormData();
  fd.append('sample', file);
  const res = await fetch(API_BASE + '/upload-sample', { method:'POST', body: fd });
  const data = await res.json();
  if (data.url) {
    alert('uploaded: ' + data.url);
    fetchSamples();
  }
});

async function fetchSamples(){
  const res = await fetch(API_BASE + '/samples-list');
  const list = await res.json();
  sampleListDiv.innerHTML = '';
  list.forEach(s=>{
    const el = document.createElement('div');
    el.innerHTML = `<button class="insert-sample">Insert</button> ${s.name}`;
    el.querySelector('.insert-sample').addEventListener('click', ()=>{
      // set sampler for track0 for demo (you can extend)
      tracks[0].sampler.set({ urls: { 'C3': s.url }, baseUrl: API_BASE });
      alert('inserted sample to Track 1');
    });
    sampleListDiv.appendChild(el);
  });
}
fetchSamples();

// mixer UI
const mixerDiv = document.getElementById('mixer');
function renderMixer() {
  mixerDiv.innerHTML = '';
  tracks.forEach((t, i) => {
    const ch = document.createElement('div');
    ch.className = 'mixer-channel';
    ch.innerHTML = `<div>${t.name}</div>
    <input type="range" min="0" max="1" step="0.01" value="${t.volume}" data-track="${i}" />
    <div>Vol</div>`;
    ch.querySelector('input').addEventListener('input', (e)=>{
      const tr = Number(e.target.dataset.track);
      tracks[tr].volume = Number(e.target.value);
      try { tracks[tr].gain.gain.value = tracks[tr].volume; } catch(e){}
      sendSync({ action:'volume', track: tr, value: tracks[tr].volume });
    });
    mixerDiv.appendChild(ch);
  });
}
renderMixer();

// peers list
function updatePeers(peers){
  peersDiv.innerHTML = '';
  peers.forEach(p => {
    const el = document.createElement('div');
    el.textContent = p;
    peersDiv.appendChild(el);
  });
}

// save/load project
document.getElementById('save-btn').addEventListener('click', async ()=>{
  const payload = {
    tracks: tracks.map(t => ({ name: t.name, pattern: t.pattern, volume: t.volume })),
    bpm: Tone.Transport.bpm.value
  };
  const res = await fetch(API_BASE + '/save-project', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ data: payload }) });
  const body = await res.json();
  if (body.id) {
    document.getElementById('project-id').value = body.id;
    alert('Saved project id: ' + body.id);
  }
});

document.getElementById('load-btn').addEventListener('click', async ()=>{
  const id = document.getElementById('project-id').value.trim();
  if (!id) return alert('enter id');
  const res = await fetch(API_BASE + '/project/' + id);
  if (!res.ok) return alert('not found');
  const data = await res.json();
  // apply project
  data.tracks.forEach((t, i) => {
    if (tracks[i]) {
      tracks[i].pattern = t.pattern;
      tracks[i].volume = t.volume;
      try { tracks[i].gain.gain.value = t.volume; } catch(e){}
    }
  });
  Tone.Transport.bpm.value = data.bpm || 120;
  renderTracks();
  renderMixer();
});

// WebSocket realtime
document.getElementById('join-btn').addEventListener('click', ()=> joinRoom(document.getElementById('room-input').value || 'default'));

function connectWS(){
  ws = new WebSocket(WS_URL);
  ws.addEventListener('open', ()=> console.log('ws open'));
  ws.addEventListener('message', (ev)=>{
    const msg = JSON.parse(ev.data);
    if (msg.type === 'welcome') { clientId = msg.id; }
    else if (msg.type === 'joined') { console.log('joined', msg.room); }
    else if (msg.type === 'peer-joined') {
      // refresh peers UI (simple)
      peersDiv.innerHTML += '<div>' + msg.id + '</div>';
    } else if (msg.type === 'sync' && msg.from !== clientId) {
      handleRemote(msg);
    }
  });
}

function joinRoom(room){
  connectWS();
  currentRoom = room;
  ws.addEventListener('open', ()=> ws.send(JSON.stringify({ type:'join', room })), { once:true });
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type:'join', room }));
}

function sendSync(payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ type:'sync', ...payload }));
}

function handleRemote(msg){
  if (msg.action === 'toggle') {
    tracks[msg.track].pattern[msg.step] = msg.value;
    renderTracks();
  } else if (msg.action === 'play') {
    Tone.Transport.start();
  } else if (msg.action === 'stop') {
    Tone.Transport.stop();
  } else if (msg.action === 'bpm') {
    Tone.Transport.bpm.value = msg.value;
    document.getElementById('bpm').value = msg.value;
  } else if (msg.action === 'volume') {
    tracks[msg.track].volume = msg.value;
    try { tracks[msg.track].gain.gain.value = msg.value; } catch(e){}
    renderMixer();
  }
}

// auto-join default room
joinRoom('default');
