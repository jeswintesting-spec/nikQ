# nikQ - Real-Time Queue Management System

nikQ is a high-fidelity, real-time Queue Token System built with Node.js, Express, Socket.io, and Vanilla Javascript/CSS. Designed to eliminate physical queues, nikQ features a powerful hybrid architecture that runs seamlessly on your local network while automatically syncing to the cloud for remote public access.

---

## 🌟 Key Features

- **📺 Public TV Display Mode**: Large, high-visibility counter board with premium airport-style chimes and vocal announcements (TTS).
- **⚙️ Operator Dashboard**: Manage counters, instantly call next tickets, recall previous numbers, manually assign tokens, and monitor daily statistics in real-time.
- **🤖 AI/ML Wait Time Prediction**: The system intelligently calculates a real-time moving average of processing speeds, giving customers highly accurate estimated wait times and exact clock predictions.
- **🌍 Zero-Cost Cloud Sync**: Automatically syncs local network data to a lightweight public key-value store. This enables you to provide a live-updating mobile tracker to your customers without paying for full backend server hosting.
- **📱 Universal Public Lookup**: A standalone frontend (`lookup.html`) that allows users anywhere on the internet to check your queue status and predict their wait time using an 8-character connection code.
- **⚡ Ultra-low latency**: Powered by Socket.io for instantaneous data-binding across all local view screens.
- **💾 JSON Persistence**: State automatically saves to `queue-db.json` locally and safely restores on server restart.

---

## 🚀 Quick Start (Local & LAN)

1. **Install Dependencies**:
   ```bash
   npm install
   ```

2. **Start the Local Server**:
   ```bash
   npm start
   ```

3. **Access the Application**:
   Open your browser to:
   - **Local view**: `http://localhost:3000`
   - **LAN / Wi-Fi sharing**: `http://<your-local-ip-address>:3000`

---

## ☁️ Deployment & Hosting Guide

nikQ's hybrid architecture gives you flexible hosting options to share your queue status with customers over the internet.

### Option 1: "Serverless" Public Lookup (Recommended & Free)
Run the core system locally on your front-desk computer (using `npm start`), and only host the `lookup.html` file on the internet.
1. Extract the `public/lookup.html` and `public/style.css` files.
2. Upload them to any free static host (e.g., **Vercel**, **Netlify**, **GitHub Pages**, or **Cloudflare Pages**).
3. Customers visit your static site, enter your unique 8-character **Lookup Code** (found on your Operator Dashboard), and monitor their queue and AI wait-time predictions live from their phones. No backend cloud costs required!

### Option 2: Full Cloud Hosting
If you require access to the Operator Dashboard from outside your local network, you can deploy the entire application.
1. Deploy the `nikQ` folder to a Node.js-compatible host (e.g., **Render**, **Railway**, **Heroku**).
2. The platform will read `package.json` and start the server automatically.
3. Access all panels (Operator, TV Display, and Lookup) directly via your hosted URL.

---

## 🗂️ Project Architecture

```
nikQ/
├── package.json          # Node dependencies & start scripts
├── server.js             # Express & Socket.io server with Cloud-Sync Engine
├── queue-db.json         # State database (auto-created & managed)
├── README.md             # Documentation
└── public/               # Frontend Assets
    ├── index.html        # Main App Layout (Operator, TV Display, Local Client)
    ├── lookup.html       # Standalone Remote Lookup interface
    ├── style.css         # Shared premium CSS styles & UI tokens
    └── app.js            # Client-side Socket handlers, ETA predictors & Audio engines
```

---

*Designed and Built for Modern Customer Experiences.*
