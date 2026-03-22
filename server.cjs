const http = require('http');
const fs = require('fs');
const express = require('express');
const { ExpressPeerServer } = require('peer');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const port = 8080;

// Re-generate certs if they don't exist (only for test/local)
// We already have them from previous step.

// 1. MAIN APP SERVER (Chat & Static Files) - Port 8080
const appServer = http.createServer(app);
const io = new Server(appServer, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, 'dist')));

// 2. STANDALONE PEER SERVER (Media Signaling) - Port 9000
const { PeerServer } = require('peer');
const peerServer = PeerServer({ 
  port: 9000, 
  host: '0.0.0.0',
  path: '/peerjs',
  debug: true,
  allow_discovery: true
});

peerServer.on('connection', (client) => {
  console.log('--- [PEER CONNECTED] --- ID:', client.getId());
});

peerServer.on('disconnect', (client) => {
  console.log('--- [PEER DISCONNECTED] --- ID:', client.getId());
});

// --- CHAT LOGIC ---
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  
  socket.on('join', (room) => {
    socket.join(room);
  });

  socket.on('message', (data) => {
    io.emit('message', data);
  });

  socket.on('call-hangup', () => {
    // Broadcast hangup to all (simple for 2 users)
    io.emit('call-hangup');
  });

  socket.on('disconnect', () => {
    console.log('User disconnected');
  });
});

appServer.listen(port, '0.0.0.0', () => {
    console.log(`\n Nitro 4.0 Suite Started!`);
    console.log(` PC/Browser (Vite): http://localhost:3000`);
    console.log(` Chat/Socket Port: 8080`);
    console.log(` Media/Peer Port: 9000`);
    console.log(` Phone/Other: http://10.41.160.81:8080`);
});
