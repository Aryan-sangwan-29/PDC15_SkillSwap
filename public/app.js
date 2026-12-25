const state = {
  user: null, socket: null, timerInterval: null, remainingSec: 0, peerConnection: null, localStream: null
};

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function updateAuthHeader() {
  const authBox = $('authActions');
  if (state.user) {
    authBox.innerHTML = `<button class="btn btn-ghost btn-sm" id="logoutBtn">Logout</button>`;
    $('logoutBtn').onclick = async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      state.user = null;
      toast('Logged out');
      navigate('/login');
    };
  } else {
    authBox.innerHTML = `
      <a class="btn btn-ghost btn-sm" href="#/login">Login</a>
      <a class="btn btn-primary btn-sm" href="#/signup">Get Started</a>
    `;
  }
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const getRoute = () => {
  const h = location.hash.replace(/^#/, '') || '/';
  return h.startsWith('/') ? h : `/${h}`;
};
const navigate = (p) => { location.hash = `#${p}`; };
const escapeHtml = (s = '') => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

function setActiveNav(route) {
  document.querySelectorAll('.nav-links a').forEach((a) => {
    const r = a.dataset.route;
    a.classList.toggle('active', route === r || (r !== '/' && route.startsWith(r)));
  });
}

function closeModal() { $('modalBackdrop').classList.add('hidden'); $('modalBody').innerHTML = ''; }
function openModal(html) { $('modalBody').innerHTML = html; $('modalBackdrop').classList.remove('hidden'); }

function cleanupRoomMedia() {
  clearInterval(state.timerInterval); state.timerInterval = null;
  if (state.peerConnection) { state.peerConnection.close(); state.peerConnection = null; }
  if (state.localStream) { state.localStream.getTracks().forEach((tr) => tr.stop()); state.localStream = null; }
}

function renderCardBuilder(cards = []) {
  return `
    <div class="card" style="margin-top:20px;">
      <div class="toolbar">
        <div>
          <h3 style="margin:0 0 4px;">My Skill Cards</h3>
          <p class="muted" style="margin:0; font-size:0.88rem;">Create or delete Teach / Learn cards anytime.</p>
        </div>
      </div>
      <form id="cardForm" class="grid-2" style="margin-bottom:18px;">
        <label>Mode
          <select name="mode">
            <option value="teach">Can Teach</option>
            <option value="learn">Want to Learn</option>
          </select>
        </label>
        <label>Skill Name <input name="skill_name" required placeholder="e.g. Python, React, Figma" /></label>
        <label>Level
          <select name="level">
            <option value="Beginner">Beginner</option>
            <option value="Intermediate" selected>Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </label>
        <label>Availability / Hours <input name="availability" placeholder="e.g. 2h • Tonight 8 PM" /></label>
        <button class="btn btn-primary btn-sm" type="submit" style="width:fit-content;">+ Add Skill Card</button>
      </form>
      <div class="grid-3">
        ${cards.map((c) => `
          <div class="note-item">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <span class="tag ${c.mode === 'teach' ? 'tag-match' : 'tag-violet'}">${c.mode === 'teach' ? 'CAN TEACH' : 'WANT TO LEARN'}</span>
              <button class="btn btn-danger btn-sm" onclick="window.deleteCard(${c.id})">Delete</button>
            </div>
            <div style="margin-top:10px; font-weight:700; font-size:1.05rem;">${escapeHtml(c.skill_name)}</div>
            <div class="muted" style="font-size:0.82rem; margin-top:4px;">${escapeHtml(c.level)} • ${escapeHtml(c.availability || 'Flexible')}</div>
          </div>
        `).join('') || '<p class="muted">No skill cards yet.</p>'}
      </div>
    </div>
  `;
}

async function render() {
  cleanupRoomMedia();
  const route = getRoute();
  setActiveNav(route);

  state.user = null; fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  updateAuthHeader();

  const app = $('app');

  if (route === '/') {
    const skills = ['Python', 'React', 'Node.js', 'SQL', 'UI/UX', 'Figma', 'Video Editing', 'System Design', 'Excel', 'Canva', 'Docker', 'C++'];
    const ticker = [...skills, ...skills].map((s) => `<span class="ticker-item">${s}</span>`).join('');
    app.innerHTML = `
      <section class="container hero-flow">
        <span class="eyebrow">Mutual Skill Exchange</span>
        <h1>Swap skills directly, <span class="grad-text">never pay tuition</span>.</h1>
        <p>Create flexible Teach &amp; Learn cards after signing up, match with peers, unlock phone numbers only after both sides accept, and run sessions with a synced timer, WebRTC video, and live notes.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#/${state.user ? 'dashboard' : 'signup'}">Get Started</a>
          <a class="btn" href="#/explore">Explore Matches</a>
        </div>
      </section>

      <div class="skill-ticker">
        <div class="ticker-track">${ticker}</div>
      </div>

      <section class="container how-section">
        <div class="how-header">
          <div>
            <span class="eyebrow">Workflow</span>
            <h2>How It Works</h2>
          </div>
          <p class="muted" style="margin:0;">Privacy-first matching from card creation to logged hours.</p>
        </div>
        <div class="how-list">
          <div class="how-step">
            <span class="step-badge">01</span>
            <h3>Account Setup</h3>
            <p>Register with name, email, phone, and password. Your number stays hidden until mutual acceptance.</p>
          </div>
          <div class="how-step">
            <span class="step-badge">02</span>
            <h3>Skill Cards</h3>
            <p>Add or remove Teach and Learn cards whenever your goals or free hours change.</p>
          </div>
          <div class="how-step">
            <span class="step-badge">03</span>
            <h3>Swap &amp; Unlock</h3>
            <p>Send a swap inquiry with an agreed timer. Accepting unlocks both partners' phone numbers.</p>
          </div>
          <div class="how-step">
            <span class="step-badge">04</span>
            <h3>Live Room</h3>
            <p>Use WebRTC calling, shared countdown timer, file uploads, and notes to credit hours.</p>
          </div>
        </div>
      </section>
    `;
    return;
  }

  if (route === '/login' || route === '/signup') {
    const isSignup = route === '/signup';
    app.innerHTML = `
      <div class="container page-wrap">
        <div class="card" style="max-width:460px; margin:20px auto;">
          <h2 style="margin-top:0;">${isSignup ? 'Create Account' : 'Login'}</h2>
          <form id="authForm" class="form-grid">
            ${isSignup ? `
              <label>Name <input name="name" required placeholder="Aryan" /></label>
              <label>Phone Number (Locked until mutual accept) <input name="phone" required placeholder="+91 98XXXXXXXX" /></label>
            ` : ''}
            <label>Email <input type="email" name="email" required placeholder="you@example.com" /></label>
            <label>Password <input type="password" name="password" required placeholder="••••••••" /></label>
            <button class="btn btn-primary" type="submit">${isSignup ? 'Create Account' : 'Login'}</button>
          </form>
          <p class="muted" style="margin-top:14px;">
            ${isSignup ? 'Have an account? <a href="#/login"><u>Login</u></a>' : 'New user? <a href="#/signup"><u>Create Account</u></a>'}
          </p>
        </div>
      </div>
    `;
    $('authForm').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await api(isSignup ? '/api/auth/signup' : '/api/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        state.user = res.user;
        toast(isSignup ? 'Account created!' : 'Logged in!');
        navigate('/dashboard');
      } catch (err) { toast(err.message); }
    };
    return;
  }

  if (!state.user) { navigate('/login'); return; }

  if (route === '/dashboard') {
    const [{ swaps }, { profiles }] = await Promise.all([api('/api/swaps'), api('/api/explore')]);
    const mutualCount = profiles.filter((p) => p.mutual_match).length;
    const activeRooms = swaps.filter((s) => s.status === 'accepted').length;
    app.innerHTML = `
      <div class="container page-wrap">
        <div class="toolbar">
          <div>
            <h2 style="margin:0 0 4px;">Hey, ${escapeHtml(state.user.name)}</h2>
            <p class="muted" style="margin:0;">Active rooms: ${activeRooms} • Cards: ${state.user.cards.length}</p>
          </div>
          <a class="btn btn-primary" href="#/explore">Find Matches</a>
        </div>
        <div class="stats-grid">
          <div class="card"><div class="muted">Exchange Hours</div><div class="stat-value">${state.user.exchange_hours}h</div></div>
          <div class="card"><div class="muted">Skill Cards</div><div class="stat-value">${state.user.cards.length}</div></div>
          <div class="card"><div class="muted">Mutual Matches</div><div class="stat-value">${mutualCount}</div></div>
          <div class="card"><div class="muted">Rating</div><div class="stat-value">★ ${state.user.rating_avg}</div></div>
        </div>
        ${renderCardBuilder(state.user.cards)}
        <div class="card" style="margin-top:20px;">
          <h3 style="margin-top:0;">Recent Swaps</h3>
          ${swaps.slice(0, 5).map((s) => `
            <div class="note-item" style="margin-bottom:10px;">
              <strong>${escapeHtml(s.partner_name)}</strong> • <span class="tag tag-violet">${escapeHtml(s.status)}</span>
              <div class="muted" style="margin-top:4px;">${escapeHtml(s.teach_skill)} ↔ ${escapeHtml(s.learn_skill)} • ${s.agreed_minutes} min</div>
              ${s.status === 'accepted' ? `<div class="row-actions"><a class="btn btn-mint btn-sm" href="#/room/${s.id}">Enter Session Room</a></div>` : ''}
            </div>
          `).join('') || '<p class="muted">No swaps yet.</p>'}
        </div>
      </div>
    `;
    bindCardForm();
    return;
  }

  if (route === '/explore') {
    app.innerHTML = `
      <div class="container page-wrap">
        <div class="toolbar">
          <h2 style="margin:0;">Explore Matches</h2>
          <input id="searchInput" style="max-width:320px;" placeholder="Search Python, React, SQL..." />
        </div>
        <div id="profilesGrid" class="grid-3"></div>
      </div>
    `;
    const loadProfiles = async (q = '') => {
      const { profiles } = await api(`/api/explore?q=${encodeURIComponent(q)}`);
      $('profilesGrid').innerHTML = profiles.map((p) => `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${escapeHtml(p.name)}</strong>
            <span class="tag ${p.mutual_match ? 'tag-match' : 'tag-violet'}">${p.mutual_match ? 'Mutual Match' : `Score ${p.match_score}`}</span>
          </div>
          <p class="muted" style="font-size:0.84rem;">★ ${p.rating_avg} • ${p.cards.length} cards</p>
          <div class="muted" style="font-size:0.8rem;">Can Teach:</div>
          <div class="tags">${p.teach_skills.map((s) => `<span class="tag">${escapeHtml(s)}</span>`).join('') || '<span class="muted">—</span>'}</div>
          <div class="muted" style="font-size:0.8rem; margin-top:10px;">Wants to Learn:</div>
          <div class="tags">${p.learn_skills.map((s) => `<span class="tag">${escapeHtml(s)}</span>`).join('') || '<span class="muted">—</span>'}</div>
          <div class="muted" style="font-size:0.84rem; margin-top:12px;">
            Phone: ${p.unlocked_phone ? `<strong>${escapeHtml(p.unlocked_phone)}</strong>` : '🔒 Locked until mutual accept'}
          </div>
          <div class="row-actions">
            <button class="btn btn-primary btn-sm" onclick="window.openSwapModal(${p.id}, '${escapeHtml(p.name)}')">Send Swap Inquiry</button>
          </div>
        </div>
      `).join('') || '<p class="muted">No other users yet.</p>';
    };
    $('searchInput').oninput = (e) => loadProfiles(e.target.value);
    await loadProfiles();
    return;
  }

  if (route === '/requests') {
    const { swaps } = await api('/api/swaps');
    app.innerHTML = `
      <div class="container page-wrap">
        <h2 style="margin-top:0;">Swap Requests</h2>
        <div class="grid-2">
          ${swaps.map((s) => `
            <div class="card">
              <div style="display:flex; justify-content:space-between;">
                <strong>${escapeHtml(s.partner_name)}</strong>
                <span class="tag tag-violet">${escapeHtml(s.status)} (${s.direction})</span>
              </div>
              <p class="muted">${escapeHtml(s.teach_skill)} ↔ ${escapeHtml(s.learn_skill)} • ${s.agreed_minutes} min</p>
              ${s.message ? `<p style="font-size:0.9rem;">"${escapeHtml(s.message)}"</p>` : ''}
              <p style="font-size:0.88rem;">Phone: ${s.partner_phone ? `<strong>${escapeHtml(s.partner_phone)}</strong>` : '🔒 Locked until accepted'}</p>
              <div class="row-actions">
                ${s.status === 'pending' && s.direction === 'incoming' ? `
                  <button class="btn btn-mint btn-sm" onclick="window.respondSwap(${s.id}, 'accept')">Accept &amp; Unlock Phone</button>
                  <button class="btn btn-danger btn-sm" onclick="window.respondSwap(${s.id}, 'decline')">Decline</button>
                ` : ''}
                ${s.status === 'accepted' ? `<a class="btn btn-primary btn-sm" href="#/room/${s.id}">Open Session Room</a>` : ''}
                ${s.status === 'completed' && s.can_rate ? `<button class="btn btn-sm" onclick="window.rateSwap(${s.id})">Rate ★ 5</button>` : ''}
              </div>
            </div>
          `).join('') || '<p class="muted">No swap requests yet.</p>'}
        </div>
      </div>
    `;
    return;
  }

  if (route === '/profile') {
    const u = state.user;
    app.innerHTML = `
      <div class="container page-wrap">
        <div class="card" style="max-width:640px;">
          <h2 style="margin-top:0;">Account Details</h2>
          <form id="profileForm" class="form-grid">
            <label>Name <input name="name" value="${escapeHtml(u.name)}" required /></label>
            <label>Phone <input name="phone" value="${escapeHtml(u.phone)}" required /></label>
            <label>Bio <textarea name="bio" rows="2">${escapeHtml(u.bio)}</textarea></label>
            <button class="btn btn-primary" type="submit" style="width:fit-content;">Save Details</button>
          </form>
        </div>
        ${renderCardBuilder(u.cards)}
      </div>
    `;
    $('profileForm').onsubmit = async (e) => {
      e.preventDefault();
      await api('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
      toast('Account updated');
      render();
    };
    bindCardForm();
    return;
  }

  if (route.startsWith('/room/')) {
    const swapId = route.split('/')[2];
    const [{ swaps }, { notes }] = await Promise.all([api('/api/swaps'), api(`/api/swaps/${swapId}/notes`)]);
    const swap = swaps.find((s) => String(s.id) === String(swapId));
    if (!swap) { app.innerHTML = '<div class="container page-wrap"><div class="card">Session not found.</div></div>'; return; }

    state.remainingSec = (swap.agreed_minutes || 60) * 60;
    app.innerHTML = `
      <div class="container page-wrap">
        <div class="toolbar">
          <div>
            <h2 style="margin:0 0 4px;">Session Room — ${escapeHtml(swap.partner_name)}</h2>
            <p class="muted" style="margin:0;">${escapeHtml(swap.teach_skill)} ↔ ${escapeHtml(swap.learn_skill)} • Phone: <strong>${escapeHtml(swap.partner_phone || 'Locked')}</strong></p>
          </div>
          <a class="btn btn-sm" href="#/requests">Back</a>
        </div>
        <div class="room-grid">
          <div class="card">
            <div class="video-stage">
              <video id="localVideo" autoplay playsinline muted></video>
              <video id="remoteVideo" autoplay playsinline></video>
            </div>
            <div class="row-actions">
              <button class="btn btn-primary btn-sm" id="startCallBtn">Start Call</button>
              <button class="btn btn-sm" id="muteBtn">Mute/Unmute</button>
            </div>
            <div class="timer-box">
              <div>
                <div class="muted" style="font-size:0.8rem;">Session Timer</div>
                <div class="timer-digits" id="timerDigits">60:00</div>
              </div>
              <div class="row-actions" style="margin:0;">
                <select id="timerSelect" style="width:auto;">
                  <option value="15">15 min</option><option value="30">30 min</option><option value="45">45 min</option>
                  <option value="60" ${swap.agreed_minutes === 60 ? 'selected' : ''}>60 min</option>
                </select>
                <button class="btn btn-mint btn-sm" id="timerStartBtn">Start</button>
                <button class="btn btn-sm" id="timerPauseBtn">Pause</button>
                <button class="btn btn-primary btn-sm" id="completeBtn">Complete &amp; Log</button>
              </div>
            </div>
          </div>
          <div class="card">
            <h3 style="margin-top:0;">Notes &amp; Files</h3>
            <div class="notes-list" id="notesList">${notes.map(renderNoteItem).join('')}</div>
            <form id="noteForm" class="form-grid">
              <textarea name="note_text" rows="2" placeholder="Write notes, links, or snippets..."></textarea>
              <input type="file" name="file" />
              <button class="btn btn-primary btn-sm" type="submit">Send</button>
            </form>
          </div>
        </div>
      </div>
    `;

    const updateDigits = () => {
      const m = String(Math.floor(state.remainingSec / 60)).padStart(2, '0');
      const s = String(state.remainingSec % 60).padStart(2, '0');
      const el = $('timerDigits');
      if (el) el.textContent = `${m}:${s}`;
    };
    updateDigits();

    const startTimerLocal = () => {
      clearInterval(state.timerInterval);
      state.timerInterval = setInterval(() => {
        if (state.remainingSec > 0) { state.remainingSec -= 1; updateDigits(); }
        else { clearInterval(state.timerInterval); toast('Timer finished!'); }
      }, 1000);
    };

    if (!state.socket) state.socket = io();
    state.socket.emit('room:join', { swapId, userName: state.user.name });
    state.socket.off('room:note');
    state.socket.on('room:note', (note) => {
      const list = $('notesList');
      if (!list) return;
      list.insertAdjacentHTML('beforeend', renderNoteItem(note));
      list.scrollTop = list.scrollHeight;
    });
    state.socket.off('room:timer');
    state.socket.on('room:timer', ({ action, remainingSeconds }) => {
      if (typeof remainingSeconds === 'number') state.remainingSec = remainingSeconds;
      updateDigits();
      if (action === 'start') startTimerLocal();
      if (action === 'pause') clearInterval(state.timerInterval);
    });

    $('timerSelect').onchange = (e) => { state.remainingSec = Number(e.target.value) * 60; updateDigits(); };
    $('timerStartBtn').onclick = () => { startTimerLocal(); state.socket.emit('room:timer', { swapId, action: 'start', remainingSeconds: state.remainingSec }); };
    $('timerPauseBtn').onclick = () => { clearInterval(state.timerInterval); state.socket.emit('room:timer', { swapId, action: 'pause', remainingSeconds: state.remainingSec }); };
    $('completeBtn').onclick = async () => {
      const mins = Number($('timerSelect').value) || swap.agreed_minutes || 60;
      const out = await api(`/api/swaps/${swapId}/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes_completed: mins }) });
      toast(`Logged ${out.hours_credited}h!`);
      navigate('/requests');
    };
    $('noteForm').onsubmit = async (e) => {
      e.preventDefault();
      try { await api(`/api/swaps/${swapId}/notes`, { method: 'POST', body: new FormData(e.target) }); e.target.reset(); }
      catch (err) { toast(err.message); }
    };

    const ensurePC = () => {
      if (state.peerConnection) return state.peerConnection;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      pc.onicecandidate = (ev) => { if (ev.candidate) state.socket.emit('room:signal', { swapId, payload: { candidate: ev.candidate } }); };
      pc.ontrack = (ev) => { const rv = $('remoteVideo'); if (rv && ev.streams[0]) rv.srcObject = ev.streams[0]; };
      if (state.localStream) state.localStream.getTracks().forEach((tr) => pc.addTrack(tr, state.localStream));
      state.peerConnection = pc;
      return pc;
    };
    state.socket.off('room:signal');
    state.socket.on('room:signal', async ({ payload }) => {
      const pc = ensurePC();
      if (payload.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        if (payload.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          state.socket.emit('room:signal', { swapId, payload: { sdp: pc.localDescription } });
        }
      } else if (payload.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
      }
    });
    $('startCallBtn').onclick = async () => {
      try {
        state.localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        $('localVideo').srcObject = state.localStream;
        const pc = ensurePC();
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        state.socket.emit('room:signal', { swapId, payload: { sdp: pc.localDescription } });
        toast('Call started');
      } catch (err) { toast(`Media error: ${err.message}`); }
    };
    $('muteBtn').onclick = () => {
      if (!state.localStream) return;
      state.localStream.getAudioTracks().forEach((tr) => { tr.enabled = !tr.enabled; });
      toast('Audio toggled');
    };
  }
}

function bindCardForm() {
  const form = $('cardForm');
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
      toast('Card added');
      render();
    } catch (err) { toast(err.message); }
  };
}

function renderNoteItem(n) {
  return `
    <div class="note-item">
      <div style="display:flex; justify-content:space-between; font-size:0.82rem;"><strong>${escapeHtml(n.sender_name)}</strong><span class="muted">${escapeHtml(n.created_at || '')}</span></div>
      ${n.note_text ? `<div style="margin-top:6px;">${escapeHtml(n.note_text)}</div>` : ''}
      ${n.file_path ? `<div style="margin-top:6px;"><a href="${escapeHtml(n.file_path)}" target="_blank"><u>📎 ${escapeHtml(n.file_name)}</u></a></div>` : ''}
    </div>
  `;
}

window.deleteCard = async (cardId) => {
  await api(`/api/cards/${cardId}`, { method: 'DELETE' });
  toast('Card deleted');
  render();
};

window.openSwapModal = (partnerId, partnerName) => {
  openModal(`
    <h3 style="margin-top:0;">Send Swap Inquiry to ${escapeHtml(partnerName)}</h3>
    <form id="swapForm" class="form-grid">
      <label>You Will Teach <input name="teach_skill" required value="${escapeHtml(state.user.teach_skills[0] || '')}" placeholder="e.g. HTML" /></label>
      <label>You Want to Learn <input name="learn_skill" required value="${escapeHtml(state.user.learn_skills[0] || '')}" placeholder="e.g. Python" /></label>
      <label>Timer (minutes)
        <select name="agreed_minutes">
          <option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>60 min</option><option value="90">90 min</option>
        </select>
      </label>
      <label>Message <textarea name="message" rows="2" placeholder="Free tonight 8 PM"></textarea></label>
      <div class="row-actions">
        <button class="btn btn-primary" type="submit">Send Inquiry</button>
        <button class="btn btn-ghost" type="button" onclick="window.closeModal()">Cancel</button>
      </div>
    </form>
  `);
  $('swapForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    body.receiver_id = partnerId;
    await api('/api/swaps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    closeModal();
    toast('Inquiry sent!');
    navigate('/requests');
  };
};

window.respondSwap = async (swapId, action) => {
  await api(`/api/swaps/${swapId}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  toast(action === 'accept' ? 'Accepted! Phone unlocked.' : 'Declined.');
  render();
};

window.rateSwap = async (swapId) => {
  await api(`/api/swaps/${swapId}/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ score: 5 }) });
  toast('Rated 5 ★');
  render();
};

window.closeModal = closeModal;
$('themeToggle').onclick = () => { const h = document.documentElement; h.dataset.theme = h.dataset.theme === 'dark' ? 'light' : 'dark'; };
$('modalBackdrop').onclick = (e) => { if (e.target === $('modalBackdrop')) closeModal(); };
window.addEventListener('hashchange', render);
render();
