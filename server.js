const express = require('express');
const http = require('http');
const https = require('https');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'queue-db.json');

// Get local LAN IP address of the server computer
function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      // Look for IPv4 addresses that are not loopback (internal)
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

// Default initial state
const defaultState = {
  appKey: null,
  counters: [
    { id: '1', name: 'Counter 1', currentToken: null, status: 'idle' }
  ],
  queue: [],
  lastTokenNumber: 0,
  history: []
};

let state = { ...defaultState };

// Load state from file if it exists
function loadState() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const data = fs.readFileSync(DB_FILE, 'utf8');
      state = JSON.parse(data);
      console.log('Queue state loaded successfully.');
      
      if (!state.appKey) {
        fetchAppKey();
      }
    } else {
      state = { ...defaultState };
      fetchAppKey();
    }
  } catch (err) {
    console.error('Error loading state, using defaults:', err);
    state = { ...defaultState };
    fetchAppKey();
  }
}

// Save state to file (excluding dynamic runtime variables like localIp)
function saveState() {
  try {
    const stateToSave = { ...state };
    delete stateToSave.localIp;
    fs.writeFileSync(DB_FILE, JSON.stringify(stateToSave, null, 2), 'utf8');
    
    // Trigger asynchronous sync to KeyVal public store for the hosted board
    if (state.appKey) {
      syncStateToCloud();
    }
  } catch (err) {
    console.error('Error saving state:', err);
  }
}

function fetchAppKey() {
  https.get('https://keyvalue.immanuel.co/api/KeyVal/GetAppKey', (res) => {
    let body = '';
    res.on('data', (chunk) => body += chunk);
    res.on('end', () => {
      if (res.statusCode === 200) {
        state.appKey = body.replace(/"/g, '').trim();
        console.log('Registered public sync App Key:', state.appKey);
        saveState();
        io.emit('state-update', state);
      } else {
        console.error('Failed to get App Key from public sync server:', res.statusCode);
      }
    });
  }).on('error', (err) => {
    console.error('Error fetching App Key (offline?):', err.message);
  });
}

function syncStateToCloud() {
  if (!state.appKey) return;

  // Build compact state string
  const counterStr = state.counters.map(c => {
    return `${c.name}~${c.currentToken !== null ? c.currentToken : ''}~${c.status}`;
  }).join('-');

  const historyStr = state.history.slice(0, 3)
    .map(h => `${h.token}x${h.counterName.replace(/ /g, '_')}`)
    .join('-');

  let totalDiffMs = 0;
  let count = 0;
  for (let i = 0; i < state.history.length - 1; i++) {
    if (state.history[i].calledAt && state.history[i+1].calledAt) {
      const diff = new Date(state.history[i].calledAt).getTime() - new Date(state.history[i+1].calledAt).getTime();
      if (diff > 0 && diff < 20 * 60 * 1000) {
        totalDiffMs += diff;
        count++;
      }
    }
  }
  const avgWaitMs = count > 0 ? Math.round(totalDiffMs / count) : 0;

  const payload = `${counterStr}SPLIT${historyStr}SPLIT${state.lastTokenNumber}x${avgWaitMs}`;

  // Hex-encode: only [0-9a-f] — fully safe in URL paths and ASP.NET
  const encoded = Buffer.from(payload).toString('hex');

  const options = {
    hostname: 'keyvalue.immanuel.co',
    port: 443,
    path: `/api/KeyVal/UpdateValue/${state.appKey}/state/${encoded}`,
    method: 'POST',
    headers: { 'Content-Length': 0 }
  };

  const req = https.request(options, (res) => {
    let body = '';
    res.on('data', (chunk) => body += chunk);
    res.on('end', () => {
      if (res.statusCode !== 200) {
        console.error('Public sync error:', res.statusCode, body.substring(0, 80));
      } else {
        console.log('Public sync OK');
      }
    });
  });

  req.on('error', (err) => {
    console.warn('Public sync failed (offline?):', err.message);
  });

  req.end();
}

loadState();
state.localIp = getLocalIpAddress();

// Sync current state to cloud on startup (if appKey already registered)
if (state.appKey) {
  syncStateToCloud();
}

// Serve static files from the public folder
app.use(express.static(path.join(__dirname, 'public')));

// Fallback to SPA index.html for custom routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Socket.io real-time connection handler
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // Send initial state upon connection
  socket.emit('state-update', state);

  // Join designated channel/room for targeting messages if needed
  socket.on('join-room', (room) => {
    socket.join(room);
    console.log(`Socket ${socket.id} joined room: ${room}`);
  });

  // Call the next token — simply increment and call the next number
  socket.on('call-next', (counterId) => {
    const counterIndex = state.counters.findIndex(c => c.id.toString() === counterId.toString());
    if (counterIndex === -1) return;

    // Increment to the next token number
    state.lastTokenNumber += 1;
    const tokenNum = state.lastTokenNumber;
    const calledAt = new Date().toISOString();

    // Update the counter
    state.counters[counterIndex].currentToken = tokenNum;
    state.counters[counterIndex].status = 'serving';

    // Push to history
    state.history.unshift({
      token: tokenNum,
      counterName: state.counters[counterIndex].name,
      calledAt
    });
    if (state.history.length > 20) state.history.pop();

    saveState();
    io.emit('state-update', state);

    // Trigger voice and flash announcement
    io.emit('token-called', {
      token: tokenNum,
      counterName: state.counters[counterIndex].name
    });
  });

  // Recall the current token on the display board
  socket.on('recall-token', (counterId) => {
    const counter = state.counters.find(c => c.id.toString() === counterId.toString());
    if (counter && counter.currentToken) {
      io.emit('token-called', {
        token: counter.currentToken,
        counterName: counter.name
      });
    }
  });

  // Skip/Hold — just clear the current token from the counter
  socket.on('skip-token', (counterId) => {
    const counterIndex = state.counters.findIndex(c => c.id.toString() === counterId.toString());
    if (counterIndex === -1) return;

    const currentToken = state.counters[counterIndex].currentToken;
    if (currentToken) {
      state.counters[counterIndex].currentToken = null;
      state.counters[counterIndex].status = 'idle';
      
      saveState();
      io.emit('state-update', state);
    }
  });

  // Manually call a specific token number
  socket.on('manual-call', ({ counterId, tokenNumber }) => {
    const counterIndex = state.counters.findIndex(c => c.id.toString() === counterId.toString());
    if (counterIndex === -1) return;

    const tokenNum = parseInt(tokenNumber, 10);
    if (isNaN(tokenNum) || tokenNum <= 0) return;

    // Check if token exists in queue, or create a mock/manual token
    let tokenObj = state.queue.find(t => Number(t.token) === Number(tokenNum));
    if (!tokenObj) {
      tokenObj = {
        token: tokenNum,
        status: 'serving',
        createdAt: new Date().toISOString(),
        isManual: true
      };
      state.queue.push(tokenObj);
    } else {
      tokenObj.status = 'serving';
    }

    tokenObj.counterId = counterId;
    tokenObj.calledAt = new Date().toISOString();

    // Mark previous serving token as completed
    const previousToken = state.counters[counterIndex].currentToken;
    if (previousToken && Number(previousToken) !== Number(tokenNum)) {
      const prevTokenObj = state.queue.find(t => Number(t.token) === Number(previousToken));
      if (prevTokenObj) prevTokenObj.status = 'completed';
    }

    state.counters[counterIndex].currentToken = tokenNum;
    state.counters[counterIndex].status = 'serving';

    // Push to history
    const historyItem = {
      token: tokenNum,
      counterName: state.counters[counterIndex].name,
      calledAt: tokenObj.calledAt
    };
    state.history.unshift(historyItem);
    if (state.history.length > 20) state.history.pop();

    // Set last token number if manual call is greater
    if (tokenNum > state.lastTokenNumber) {
      state.lastTokenNumber = tokenNum;
    }

    saveState();
    io.emit('state-update', state);

    io.emit('token-called', {
      token: tokenNum,
      counterName: state.counters[counterIndex].name
    });
  });

  // Add a new counter
  socket.on('add-counter', (name) => {
    if (!name || name.trim() === '') return;
    const newId = (state.counters.length > 0) 
      ? (Math.max(...state.counters.map(c => parseInt(c.id))) + 1).toString() 
      : '1';
    
    state.counters.push({
      id: newId,
      name: name.trim(),
      currentToken: null,
      status: 'idle'
    });

    saveState();
    io.emit('state-update', state);
  });

  // Delete a counter
  socket.on('delete-counter', (counterId) => {
    const counterIndex = state.counters.findIndex(c => c.id.toString() === counterId.toString());
    if (counterIndex === -1) return;

    // Reset current token if serving
    const currentToken = state.counters[counterIndex].currentToken;
    if (currentToken) {
      const tokenObj = state.queue.find(t => Number(t.token) === Number(currentToken));
      if (tokenObj) tokenObj.status = 'completed';
    }

    state.counters.splice(counterIndex, 1);
    saveState();
    io.emit('state-update', state);
  });

  // Reset the entire queue
  socket.on('reset-queue', () => {
    state.queue = [];
    state.lastTokenNumber = 0;
    state.history = [];
    state.counters.forEach(c => {
      c.currentToken = null;
      c.status = 'idle';
    });

    saveState();
    io.emit('state-update', state);
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Queue token server is running on http://localhost:${PORT}`);
});
