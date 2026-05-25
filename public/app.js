// ==========================================================================
// AUDIO & SPEECH SYNTHESIS ENGINE
// ==========================================================================
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Initialize Audio Context on user interaction
  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // Play a premium airport-style chime
  playChime() {
    if (this.muted) return;
    this.init();
    
    const now = this.ctx.currentTime;
    
    // Chime Note 1
    const osc1 = this.ctx.createOscillator();
    const gain1 = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(554.37, now); // C#5
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.2, now + 0.05);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc1.connect(gain1);
    gain1.connect(this.ctx.destination);
    
    // Chime Note 2 (Delayed)
    const osc2 = this.ctx.createOscillator();
    const gain2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(698.46, now + 0.15); // F5
    gain2.gain.setValueAtTime(0, now + 0.15);
    gain2.gain.linearRampToValueAtTime(0.2, now + 0.20);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc2.connect(gain2);
    gain2.connect(this.ctx.destination);
    
    osc1.start(now);
    osc1.stop(now + 0.4);
    
    osc2.start(now + 0.15);
    osc2.stop(now + 0.6);
  }

  // Announce the token call aloud using Speech Synthesis
  speakAnnouncement(text) {
    if (this.muted) return;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel(); // Cancel active speech
      
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.90; // Slightly slow and clear
      utterance.pitch = 1.05;
      
      // Select appropriate English voice if available
      const voices = window.speechSynthesis.getVoices();
      const voice = voices.find(v => v.lang.startsWith('en') && 
        (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Zira') || v.name.includes('Samantha')));
      
      if (voice) utterance.voice = voice;

      // Delayed slightly to let the chime play first
      setTimeout(() => {
        window.speechSynthesis.speak(utterance);
      }, 500);
    }
  }
}

// ==========================================================================
// CLIENT ROUTER & STATE CONTROLLER
// ==========================================================================
class AppController {
  constructor() {
    this.socket = null;
    this.state = {
      counters: [],
      queue: [],
      lastTokenNumber: 0,
      history: []
    };
    this.currentView = 'landing';
    this.audio = new AudioEngine();
    
    // Active token being called on display board (to trigger animation)
    this.activeCallCounterId = null;
    this.announcementTimeout = null;
  }

  init() {
    // Connect to WebSocket server
    this.socket = io();

    // Setup Socket.io event listeners
    this.socket.on('connect', () => {
      this.updateConnectionStatus(true);
    });

    this.socket.on('disconnect', () => {
      this.updateConnectionStatus(false);
    });

    this.socket.on('state-update', (newState) => {
      this.state = newState;
      this.render();
    });

    this.socket.on('token-called', (data) => {
      this.handleTokenCalled(data);
    });

    // Handle initial route from URL parameters
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    if (viewParam && ['landing', 'admin', 'display', 'board', 'lookup'].includes(viewParam)) {
      this.navigateTo(viewParam);
    } else {
      this.navigateTo('landing');
    }

    // Trigger voices preloading
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  }

  updateConnectionStatus(isConnected) {
    const el = document.getElementById('connection-status');
    if (el) {
      if (isConnected) {
        el.textContent = 'Connected';
        el.className = 'status-badge connected';
      } else {
        el.textContent = 'Disconnected';
        el.className = 'status-badge disconnected';
      }
    }
  }

  navigateTo(viewName) {
    this.currentView = viewName;
    
    // Update active view sections in HTML
    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.remove('active');
    });

    const activeSec = document.getElementById(`view-${viewName}`);
    if (activeSec) {
      activeSec.classList.add('active');
    }

    // Show/hide Exit View button
    const homeBtn = document.getElementById('home-btn');
    if (homeBtn) {
      homeBtn.style.display = (viewName === 'landing') ? 'none' : 'inline-flex';
    }

    // Modify URL parameter for clean navigation bookmarking
    const url = new URL(window.location);
    if (viewName === 'landing') {
      url.searchParams.delete('view');
    } else {
      url.searchParams.set('view', viewName);
    }
    window.history.pushState({}, '', url);

    // Join room on backend
    if (this.socket) {
      this.socket.emit('join-room', viewName);
    }

    // Special view logic
    if (viewName === 'display') {
      // Trigger audio confirmation overlay
      document.getElementById('audio-optin-overlay').style.display = 'flex';
      // Load QR Code dynamically
      this.renderQRCode();
    } else {
      document.getElementById('audio-optin-overlay').style.display = 'none';
    }

    if (viewName === 'lookup') {
      const resultsPanel = document.getElementById('lookup-results-panel');
      const input = document.getElementById('lookup-code-input');
      if (!this.lookupConnected) {
        if (resultsPanel) resultsPanel.style.display = 'none';
        if (input) input.value = '';
      }
    } else {
      if (this.lookupInterval) {
        clearInterval(this.lookupInterval);
        this.lookupInterval = null;
      }
      this.lookupConnected = false;
    }

    this.render();
  }

  // Render method - routes state modifications to specific HTML builders
  render() {
    if (this.currentView === 'admin') {
      this.renderAdminView();
    } else if (this.currentView === 'display') {
      this.renderDisplayView();
    } else if (this.currentView === 'board') {
      this.renderBoardView();
    } else if (this.currentView === 'lookup') {
      this.renderLookupView();
    }
  }

  // ==========================================================================
  // ADMINISTRATIVE VIEW RENDERING & CONTROLLERS
  // ==========================================================================
  renderAdminView() {
    // Update administrative stats
    const codeEl = document.getElementById('admin-inst-code');
    if (codeEl) {
      codeEl.textContent = this.state.appKey ? this.state.appKey.toUpperCase() : 'Offline';
    }

    document.getElementById('admin-stat-waiting').textContent = this.state.lastTokenNumber;
    document.getElementById('admin-stat-total').textContent = this.state.history.length;
    document.getElementById('admin-stat-counters').textContent = this.state.counters.length;

    // Render counters grid cards
    const grid = document.getElementById('admin-counters-grid');
    grid.innerHTML = '';

    if (this.state.counters.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column: 1/-1">No counters configured. Use the form on the right to create one.</div>`;
    }

    this.state.counters.forEach(counter => {
      const isServing = counter.status === 'serving' && counter.currentToken !== null;
      const card = document.createElement('div');
      card.className = `counter-ctrl-card ${isServing ? 'serving' : 'idle'}`;

      card.innerHTML = `
        <div class="counter-ctrl-card-header">
          <div class="counter-title-wrap">
            <span class="counter-num-badge">ID: ${counter.id}</span>
            <span class="counter-name">${counter.name}</span>
          </div>
          <button class="btn-delete-counter" onclick="appController.deleteCounter('${counter.id}')" title="Delete Counter">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
        
        <div class="counter-serving-value">
          <span class="serving-label">Currently Serving</span>
          <span class="serving-number">${counter.currentToken || '—'}</span>
        </div>

        <div class="counter-actions-grid">
          <button class="btn btn-primary" onclick="appController.callNext('${counter.id}')">
            Call Next
          </button>
          <button class="btn btn-secondary" onclick="appController.recallToken('${counter.id}')" ${!counter.currentToken ? 'disabled' : ''}>
            Recall
          </button>
        </div>
        
        <button class="btn btn-secondary btn-full" onclick="appController.skipToken('${counter.id}')" ${!counter.currentToken ? 'disabled' : ''}>
          Skip / Hold
        </button>

        <form class="manual-call-form" onsubmit="appController.handleManualCall(event, '${counter.id}')">
          <input type="number" placeholder="Token #" min="1" required id="manual-val-${counter.id}">
          <button type="submit" class="btn btn-secondary manual-call-btn">Call</button>
        </form>
      `;
      grid.appendChild(card);
    });

  }

  // Admin emitter shortcuts
  callNext(counterId) {
    this.socket.emit('call-next', counterId);
  }

  recallToken(counterId) {
    this.socket.emit('recall-token', counterId);
  }

  skipToken(counterId) {
    this.socket.emit('skip-token', counterId);
  }

  handleManualCall(event, counterId) {
    event.preventDefault();
    const input = document.getElementById(`manual-val-${counterId}`);
    if (input && input.value) {
      this.socket.emit('manual-call', {
        counterId: counterId,
        tokenNumber: input.value
      });
      input.value = '';
    }
  }

  handleAddCounter(event) {
    event.preventDefault();
    const input = document.getElementById('new-counter-name');
    if (input && input.value.trim() !== '') {
      this.socket.emit('add-counter', input.value.trim());
      input.value = '';
    }
  }

  deleteCounter(counterId) {
    if (confirm('Are you sure you want to delete this counter?')) {
      this.socket.emit('delete-counter', counterId);
    }
  }

  confirmResetQueue() {
    if (confirm('CAUTION: This will clear all history and reset token numbering back to 0. Proceed?')) {
      this.socket.emit('reset-queue');
    }
  }

  showToast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast-msg toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    // Trigger fade-in
    requestAnimationFrame(() => toast.classList.add('visible'));
    setTimeout(() => {
      toast.classList.remove('visible');
      setTimeout(() => toast.remove(), 400);
    }, 3500);
  }

  confirmResetQueue() {
    if (confirm('CAUTION: This will wipe out all statistics, queue list, active ticket states and restart token numberings from 0. Proceed?')) {
      this.socket.emit('reset-queue');
    }
  }

  // ==========================================================================
  // PUBLIC DISPLAY VIEW RENDERING & CONTROLLERS
  // ==========================================================================
  enableDisplayAudio() {
    this.audio.init();
    document.getElementById('audio-optin-overlay').style.display = 'none';
    
    // Unmute visual button
    const btn = document.getElementById('display-audio-toggle');
    if (btn) {
      this.audio.muted = false;
      btn.querySelector('.icon-on').style.display = 'inline';
      btn.querySelector('.icon-off').style.display = 'none';
    }
  }

  toggleAudio() {
    this.audio.muted = !this.audio.muted;
    const btn = document.getElementById('display-audio-toggle');
    if (btn) {
      if (this.audio.muted) {
        btn.querySelector('.icon-on').style.display = 'none';
        btn.querySelector('.icon-off').style.display = 'inline';
      } else {
        this.audio.init();
        btn.querySelector('.icon-on').style.display = 'inline';
        btn.querySelector('.icon-off').style.display = 'none';
      }
    }
  }

  renderQRCode() {
    const qrContainer = document.getElementById('qrcode');
    const displayUrlText = document.getElementById('display-url-text');
    if (qrContainer) {
      // Use local IP sent by server if present, otherwise fallback to window hostname
      const hostIp = this.state.localIp || window.location.hostname;
      const port = window.location.port ? `:${window.location.port}` : '';
      const protocol = window.location.protocol;
      const clientUrl = `${protocol}//${hostIp}${port}/?view=client`;
      
      const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&color=0b0f19&data=${encodeURIComponent(clientUrl)}`;
      qrContainer.innerHTML = `<img src="${qrApiUrl}" alt="QR" width="140" height="140" style="display:block; border-radius: 4px;" />`;
      
      if (displayUrlText) {
        displayUrlText.textContent = clientUrl;
      }
    }
  }

  renderDisplayView() {
    // Render current active serving grid
    const grid = document.getElementById('display-counters-grid');
    grid.innerHTML = '';

    if (this.state.counters.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column: 1/-1; font-size: 1.5rem;">No counters configured. Please initialize counters on the Admin Panel.</div>`;
    }

    this.state.counters.forEach(counter => {
      const isServing = counter.status === 'serving' && counter.currentToken !== null;
      const isNewlyCalled = this.activeCallCounterId === counter.id;
      
      const card = document.createElement('div');
      card.className = `display-card-item ${isServing ? '' : 'idle'} ${isNewlyCalled ? 'active-call' : ''}`;
      
      card.innerHTML = `
        <span class="display-card-counter-name">${counter.name}</span>
        <span class="display-card-token-number">${counter.currentToken || 'WAIT'}</span>
      `;
      grid.appendChild(card);
    });

    // Render history list
    const historyList = document.getElementById('display-history-list');
    historyList.innerHTML = '';
    
    if (this.state.history.length === 0) {
      historyList.innerHTML = `<p class="empty-state" style="padding: 10px 0;">No tickets called yet.</p>`;
    } else {
      this.state.history.slice(0, 8).forEach(item => {
        const row = document.createElement('div');
        row.className = 'history-item-row';
        row.innerHTML = `
          <span class="history-token">Token ${item.token}</span>
          <span class="history-counter-name">${item.counterName}</span>
        `;
        historyList.appendChild(row);
      });
    }
  }

  // Handles token calls, triggers animations, chimes and voice outputs
  handleTokenCalled(data) {
    // Find the counter ID based on counter name
    const counter = this.state.counters.find(c => c.name === data.counterName);
    if (!counter) return;

    // Trigger visual blinking/glowing indicator on display page
    this.activeCallCounterId = counter.id;
    this.render();

    // Trigger banner announcement alert
    const banner = document.getElementById('announcement-banner');
    if (banner) {
      banner.querySelector('.announcement-token').textContent = `TOKEN ${data.token}`;
      banner.querySelector('.announcement-counter').textContent = data.counterName.toUpperCase();
      banner.classList.add('show');
    }

    // Play chime sound
    this.audio.playChime();
    
    // Vocal speech announcement
    const announceText = `Token number ${data.token}. Please proceed to ${data.counterName}.`;
    this.audio.speakAnnouncement(announceText);

    // Stop animation and hide banner after 6 seconds
    if (this.announcementTimeout) clearTimeout(this.announcementTimeout);
    this.announcementTimeout = setTimeout(() => {
      this.activeCallCounterId = null;
      if (banner) banner.classList.remove('show');
      this.render();
    }, 6500);

  }

  // Populate the mobile Live Status Board view
  renderBoardView() {
    // Stats calculation
    const activeServingCount = this.state.counters.filter(c => c.status === 'serving' && c.currentToken !== null).length;

    const statServing = document.getElementById('board-stat-serving');
    const statWaiting = document.getElementById('board-stat-waiting');
    if (statServing) statServing.textContent = activeServingCount;
    if (statWaiting) statWaiting.textContent = this.state.lastTokenNumber;

    // Render counters status list
    const container = document.getElementById('board-counters-list');
    if (container) {
      container.innerHTML = '';

      if (this.state.counters.length === 0) {
        container.innerHTML = `<p class="empty-state">No active counters.</p>`;
      } else {
        this.state.counters.forEach(c => {
          const isServing = c.status === 'serving' && c.currentToken !== null;
          const row = document.createElement('div');
          row.className = 'client-counter-row';
          row.innerHTML = `
            <span class="client-counter-name">${c.name}</span>
            <span class="client-counter-token ${isServing ? '' : 'idle'}">
              ${isServing ? `Serving #${c.currentToken}` : 'Idle'}
            </span>
          `;
          container.appendChild(row);
        });
      }
    }

    // Render history list
    const historyList = document.getElementById('board-history-list');
    if (historyList) {
      historyList.innerHTML = '';

      if (this.state.history.length === 0) {
        historyList.innerHTML = `<p class="empty-state" style="padding: 10px 0;">No announcements yet.</p>`;
      } else {
        this.state.history.slice(0, 5).forEach(item => {
          const row = document.createElement('div');
          row.className = 'history-item-row';
          row.innerHTML = `
            <span class="history-token">Token ${item.token}</span>
            <span class="history-counter-name">${item.counterName}</span>
          `;
          historyList.appendChild(row);
        });
      }
    }
  }

  // Handle Wait Time Prediction (ML/Average based)
  handleETA(event) {
    event.preventDefault();
    const input = document.getElementById('eta-token-number');
    const resultDiv = document.getElementById('eta-result');
    
    if (input && input.value && resultDiv) {
      const targetToken = parseInt(input.value, 10);
      
      // Basic validation
      if (isNaN(targetToken) || targetToken <= 0) {
        resultDiv.textContent = 'Please enter a valid token number.';
        resultDiv.style.color = 'var(--color-danger)';
        return;
      }
      
      const currentToken = this.state.lastTokenNumber;
      
      if (targetToken <= currentToken) {
        resultDiv.textContent = 'This token has already been called!';
        resultDiv.style.color = 'var(--color-warning)';
        return;
      }
      
      // Calculate average time between calls using history
      const history = this.state.history;
      if (!history || history.length < 2) {
        resultDiv.textContent = 'Not enough data to calculate wait time yet.';
        resultDiv.style.color = 'var(--color-warning)';
        return;
      }
      
      // Sort history chronologically to calculate differences
      const sortedHistory = [...history].sort((a, b) => new Date(a.calledAt) - new Date(b.calledAt));
      
      let totalDiffMs = 0;
      let count = 0;
      
      for (let i = 1; i < sortedHistory.length; i++) {
        const diff = new Date(sortedHistory[i].calledAt) - new Date(sortedHistory[i-1].calledAt);
        // Filter out extreme outliers (e.g. pauses longer than 20 mins)
        if (diff > 0 && diff < 20 * 60 * 1000) {
          totalDiffMs += diff;
          count++;
        }
      }
      
      if (count === 0) {
        resultDiv.textContent = 'Cannot calculate an accurate estimate yet.';
        resultDiv.style.color = 'var(--color-warning)';
        return;
      }
      
      const avgWaitMs = totalDiffMs / count;
      const tokensAhead = targetToken - currentToken;
      const estimatedWaitMs = tokensAhead * avgWaitMs;
      
      const estimatedTime = new Date(Date.now() + estimatedWaitMs);
      const mins = Math.max(1, Math.round(estimatedWaitMs / 60000));
      const timeStr = estimatedTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      
      resultDiv.textContent = `~${mins} min wait (around ${timeStr})`;
      resultDiv.style.color = 'var(--color-success)';
    }
  }

  handleLookupETA(event) {
    event.preventDefault();
    const input = document.getElementById('lookup-eta-input');
    const resultDiv = document.getElementById('lookup-eta-result');
    
    const sourceState = (this.lookupMode === 'remote') ? this.lookupState : this.state;
    if (!input || !input.value || !resultDiv || !sourceState) return;
    
    const targetToken = parseInt(input.value, 10);
    
    if (isNaN(targetToken) || targetToken <= 0) {
      resultDiv.textContent = 'Please enter a valid token number.';
      resultDiv.style.color = 'var(--color-danger)';
      return;
    }
    
    const currentToken = sourceState.lastTokenNumber;
    
    if (targetToken <= currentToken) {
      resultDiv.textContent = 'This token has already been called!';
      resultDiv.style.color = 'var(--color-warning)';
      return;
    }

    let avgWaitMs = 0;
    
    if (this.lookupMode === 'remote') {
      avgWaitMs = sourceState.avgWaitMs;
    } else {
      // Local fallback calculation
      const history = sourceState.history;
      if (history && history.length >= 2) {
        const sortedHistory = [...history].sort((a, b) => new Date(a.calledAt) - new Date(b.calledAt));
        let totalDiffMs = 0;
        let count = 0;
        for (let i = 1; i < sortedHistory.length; i++) {
          if (sortedHistory[i].calledAt && sortedHistory[i-1].calledAt) {
            const diff = new Date(sortedHistory[i].calledAt) - new Date(sortedHistory[i-1].calledAt);
            if (diff > 0 && diff < 20 * 60 * 1000) {
              totalDiffMs += diff;
              count++;
            }
          }
        }
        if (count > 0) avgWaitMs = totalDiffMs / count;
      }
    }
    
    if (!avgWaitMs || avgWaitMs <= 0) {
      resultDiv.textContent = 'Not enough data to calculate wait time yet.';
      resultDiv.style.color = 'var(--color-warning)';
      return;
    }
    
    const tokensAhead = targetToken - currentToken;
    const estimatedWaitMs = tokensAhead * avgWaitMs;
    
    const estimatedTime = new Date(Date.now() + estimatedWaitMs);
    const mins = Math.max(1, Math.round(estimatedWaitMs / 60000));
    const timeStr = estimatedTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    resultDiv.textContent = `~${mins} min wait (around ${timeStr})`;
    resultDiv.style.color = 'var(--color-success)';
  }

  // Handle lookup submission
  handleLookup(event) {
    event.preventDefault();
    const input = document.getElementById('lookup-code-input');
    const resultsPanel = document.getElementById('lookup-results-panel');
    const instName = document.getElementById('lookup-inst-name');
    
    if (input && input.value) {
      const code = input.value.trim().toLowerCase();
      
      // If code is NIKQ or matches current state's local appKey, run local fallback
      if (code === 'nikq' || (this.state && this.state.appKey && code === this.state.appKey.toLowerCase())) {
        this.lookupConnected = true;
        this.lookupMode = 'local';
        if (this.lookupInterval) {
          clearInterval(this.lookupInterval);
          this.lookupInterval = null;
        }
        if (resultsPanel) resultsPanel.style.display = 'block';
        if (instName) instName.textContent = 'Local nikQ Queue Status';
        this.renderLookupView();
      } else {
        // Fetch from KeyVal API (Remote/Hosted Mode)
        this.lookupMode = 'remote';
        this.lookupCode = code;
        
        // Show loading state
        if (instName) instName.textContent = 'Connecting...';
        if (resultsPanel) resultsPanel.style.display = 'block';
        
        this.fetchLookupState((err) => {
          if (err) {
            alert('Lookup failed: Code not found or sync server offline. Please make sure the code matches the Lookup Code shown on the Operator Panel.');
            this.lookupConnected = false;
            if (resultsPanel) resultsPanel.style.display = 'none';
          } else {
            this.lookupConnected = true;
            if (instName) instName.textContent = `Queue Status for ${code.toUpperCase()}`;
            
            // Start polling every 3 seconds
            if (this.lookupInterval) clearInterval(this.lookupInterval);
            this.lookupInterval = setInterval(() => this.fetchLookupState(), 3000);
          }
        });
      }
    }
  }

  // Fetch queue state from public keyvalue API
  fetchLookupState(callback) {
    if (!this.lookupCode) {
      if (callback) callback(new Error('No code specified'));
      return;
    }

    fetch(`https://keyvalue.immanuel.co/api/KeyVal/GetValue/${this.lookupCode}/state`)
      .then(res => res.json())
      .then(data => {
        if (!data || data === '""' || data === '') throw new Error('Empty state');
        
        // Strip JSON string quotes from API response
        const encoded = typeof data === 'string' ? data.replace(/^"|"$/g, '') : String(data);
        if (!encoded) throw new Error('Empty state');

        // Hex decode
        const raw = encoded.match(/.{1,2}/g).map(b => String.fromCharCode(parseInt(b, 16))).join('');

        // Parse: "Name~token~status-...SPLITtoken1xCounterName-...SPLITlastTokenxavgWaitMs"
        const splitParts = raw.split('SPLIT');
        const countersPart = splitParts[0] || '';
        const historyPart = splitParts[1] || '';
        const extraPart = splitParts[2] || '';

        let lastTokenNumber = 0;
        let avgWaitMs = 0;
        if (extraPart) {
          const xIdx = extraPart.indexOf('x');
          if (xIdx >= 0) {
            lastTokenNumber = Number(extraPart.substring(0, xIdx));
            avgWaitMs = Number(extraPart.substring(xIdx + 1));
          }
        }

        const counters = countersPart.split('-').filter(Boolean).map(entry => {
          const parts = entry.split('~');
          return {
            name: parts[0] || '',
            currentToken: parts[1] ? Number(parts[1]) : null,
            status: parts[2] || 'idle'
          };
        });

        const history = historyPart.split('-').filter(Boolean).map(entry => {
          const xIdx = entry.indexOf('x');
          return {
            token: Number(entry.substring(0, xIdx)),
            counterName: entry.substring(xIdx + 1).replace(/_/g, ' ')
          };
        });

        this.lookupState = { counters, history, lastTokenNumber, avgWaitMs };
        this.renderLookupView();
        if (callback) callback(null);
      })
      .catch(err => {
        console.error('Fetch lookup state failed:', err);
        if (callback) callback(err);
      });
  }


  // Populate the Universal Lookup View dynamically
  renderLookupView() {
    if (!this.lookupConnected) return;

    // Use remote lookupState or fall back to local state
    const sourceState = (this.lookupMode === 'remote') ? this.lookupState : this.state;
    if (!sourceState) return;

    // Render mini counters grid
    const grid = document.getElementById('lookup-board-grid');
    if (grid) {
      grid.innerHTML = '';
      if (!sourceState.counters || sourceState.counters.length === 0) {
        grid.innerHTML = `<p class="empty-state">No active counters.</p>`;
      } else {
        sourceState.counters.forEach(c => {
          const isServing = c.status === 'serving' && c.currentToken !== null;
          const card = document.createElement('div');
          card.className = `display-card-item ${isServing ? 'active-call' : 'idle'}`;
          card.style.padding = '16px';
          card.style.minHeight = '120px';
          
          card.innerHTML = `
            <div class="display-card-counter-name" style="font-size: 1.1rem; margin-bottom: 4px;">${c.name}</div>
            <div class="display-card-token-number" style="font-size: 2.5rem;">
              ${isServing ? `#${c.currentToken}` : 'Idle'}
            </div>
          `;
          grid.appendChild(card);
        });
      }
    }

    // Render history
    const historyList = document.getElementById('lookup-history-list');
    if (historyList) {
      historyList.innerHTML = '';
      const historyItems = sourceState.history || [];
      if (historyItems.length === 0) {
        historyList.innerHTML = `<p class="empty-state" style="padding: 10px 0;">No announcements yet.</p>`;
      } else {
        historyItems.slice(0, 5).forEach(item => {
          const row = document.createElement('div');
          row.className = 'history-item-row';
          row.style.padding = '8px 12px';
          row.innerHTML = `
            <span class="history-token">Token ${item.token}</span>
            <span class="history-counter-name">${item.counterName}</span>
          `;
          historyList.appendChild(row);
        });
      }
    }
  }
}

// Instantiate and start app controller on load
const appController = new AppController();
window.addEventListener('DOMContentLoaded', () => {
  appController.init();
});
