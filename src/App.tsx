import React, { useState, useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import Peer, { MediaConnection } from 'peerjs';
import { 
  Send, Phone, PhoneOff, Mic, MicOff, User, 
  Settings, MessageSquare, ShieldCheck, Wifi, WifiOff 
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Message {
  id: string;
  sender: string;
  text: string;
  timestamp: Date;
}

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [peer, setPeer] = useState<Peer | null>(null);
  const [myId, setMyId] = useState<string>('');
  const [targetId, setTargetId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);
  
  // Call States
  const [currentCall, setCurrentCall] = useState<MediaConnection | null>(null);
  const [incomingCall, setIncomingCall] = useState<MediaConnection | null>(null);
  const [isCalling, setIsCalling] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [audioActivity, setAudioActivity] = useState(0);
  
  const localAudioRef = useRef<HTMLAudioElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
        // Connect DIRECTLY to backend (port 8080) to avoid port 5000 conflict
        const CURRENT_HOST = window.location.hostname && window.location.hostname !== 'localhost' 
            ? window.location.hostname 
            : (window.location.port === '3000' ? 'localhost' : '10.41.160.81');

        // Connect to MAIN SERVER (Chat & Messaging) - Port 8080
        const SERVER_URL = `http://${CURRENT_HOST}:8080`;
        const newSocket = io(SERVER_URL, {
            transports: ['websocket'],
            secure: false
        });
        setSocket(newSocket);

        newSocket.on('connect', () => setIsConnected(true));
        newSocket.on('call-hangup', () => endCallLocally());

        newSocket.on('message', (msg: Message) => {
          setMessages((prev) => [...prev, msg]);
        });

        // Connect to MEDIA SERVER (Audio/Video Signaling) - Port 9000
        const pId = 'nitro-' + Math.floor(Math.random() * 9000 + 1000);
        const newPeer = new Peer(pId, {
            host: CURRENT_HOST,
            port: 9000,
            path: '/peerjs',
            secure: false,
            debug: 3,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' }
                ],
                sdpSemantics: 'unified-plan'
            }
        });
        setPeer(newPeer);

        newPeer.on('open', (id) => setMyId(id));
        newPeer.on('call', (call) => setIncomingCall(call));
        newPeer.on('error', (err) => {
            console.error("PeerJS Error:", err);
            setErrorStatus("Peer: " + err.type);
        });

        // CRITICAL: Ask for Mic on Mount for APK Permission
        navigator.mediaDevices.getUserMedia({ audio: true })
          .catch(e => setErrorStatus("Mic: " + e.message));

        return () => {
            newSocket.close();
            newPeer.destroy();
        };
    } catch (e: any) {
        setErrorStatus("Init Error: " + e.message);
    }
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = () => {
    if (!inputText.trim() || !socket) return;
    const msg: Message = {
      id: Math.random().toString(36).substring(7),
      sender: myId,
      text: inputText,
      timestamp: new Date(),
    };
    socket.emit('message', msg);
    setInputText('');
  };

  const endCall = () => {
    socket?.emit('call-hangup');
    endCallLocally();
  };

  const endCallLocally = () => {
    currentCall?.close();
    setCurrentCall(null);
    setIsCalling(false);
    setIsLive(false);
    if (remoteAudioRef.current) {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
    }
    if (localAudioRef.current) localAudioRef.current.srcObject = null;
  };

  const startAudioEngine = async () => {
    try {
        if (!audioContextRef.current) {
            audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
        if (audioContextRef.current.state === 'suspended') {
            await audioContextRef.current.resume();
        }
    } catch (e) {
        console.error("Audio Context Start Error:", e);
    }
  };

  const setupVisualizer = (stream: MediaStream) => {
    try {
        if (!audioContextRef.current) return;
        const ctx = audioContextRef.current;
        const source = ctx.createMediaStreamSource(stream);
        const analyzer = ctx.createAnalyser();
        analyzer.fftSize = 64; // Smaller for performance
        source.connect(analyzer);

        const data = new Uint8Array(analyzer.frequencyBinCount);
        const check = () => {
            if (!stream.active) {
                setAudioActivity(0);
                return;
            }
            analyzer.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b) / data.length;
            setAudioActivity(avg);
            requestAnimationFrame(check);
        };
        check();
    } catch (e) {
        console.error("Visualizer Error:", e);
    }
  };

  const setupCall = (call: MediaConnection, localStream: MediaStream) => {
    setCurrentCall(call);
    if (localAudioRef.current) {
        localAudioRef.current.srcObject = localStream;
        localAudioRef.current.muted = true; // Always mute local
    }

    call.on('stream', (remoteStream) => {
        console.log("--- [REMOTE STREAM ARRIVED] --- Tracks:", remoteStream.getAudioTracks().length);
        setIsLive(true);
        setIsCalling(false);
        setupVisualizer(remoteStream);

        if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remoteStream;
            remoteAudioRef.current.muted = false;
            remoteAudioRef.current.volume = 1.0;
            
            // Explicit play with a tiny delay (works better for mobile webview)
            setTimeout(() => {
                remoteAudioRef.current?.play().catch(e => {
                    setErrorStatus("Audio Play Error: " + e.message);
                    console.error("Remote Audio Error:", e);
                });
            }, 100);
        }
    });

    call.on('close', () => endCallLocally());
    call.on('error', () => endCallLocally());
  };

  const startCall = async () => {
    if (!targetId || !peer) return alert("Enter ID!");
    setIsCalling(true);
    setIsLive(false);
    await startAudioEngine();
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const call = peer.call(targetId, stream);
        setupCall(call, stream);
    } catch (err) {
        setIsCalling(false);
    }
  };

  const answerCall = async () => {
    if (!incomingCall) return;
    await startAudioEngine();
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        incomingCall.answer(stream);
        setupCall(incomingCall, stream);
        setIncomingCall(null);
    } catch (err) {
        setIncomingCall(null);
    }
  };

  return (
    <div className="flex flex-col h-screen max-w-lg mx-auto bg-nitro-bg relative shadow-2xl overflow-hidden font-sans">
      <header className="glass p-4 flex items-center justify-between border-b border-white/10 z-20">
        <div className="flex items-center gap-3">
          <div className="bg-gradient-to-br from-indigo-500 to-purple-600 p-2 rounded-xl shadow-lg ring-1 ring-white/20">
            <ShieldCheck size={24} className="text-white" />
          </div>
          <div>
            <h1 className="font-bold text-lg leading-none">NITRO 4.0</h1>
            <div className="flex items-center gap-2 mt-1">
              {isConnected ? <Wifi size={12} className="text-green-400" /> : <WifiOff size={12} className="text-red-400" />}
              <span className="text-[10px] text-gray-400 font-mono tracking-wider">
                {errorStatus ? <span className="text-red-500">{errorStatus}</span> : (myId || "CONNECTING...")}
              </span>
            </div>
          </div>
        </div>
      </header>

      <section className="p-3 bg-white/5 flex gap-2 border-b border-white/5">
        <div className="flex-1 relative">
            <User className="absolute left-3 top-2.5 text-gray-500" size={16} />
            <input 
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder="Call by ID..." 
                className="w-full bg-black/40 border border-white/10 rounded-full py-1.5 pl-10 pr-4 text-sm focus:outline-none focus:border-indigo-500/50 text-white"
            />
        </div>
        <button onClick={startCall} className="bg-nitro-call p-2 rounded-full shadow-lg"><Phone size={18} className="text-white" /></button>
      </section>

      <main className="flex-1 overflow-y-auto p-4 space-y-4 pt-6 pb-20 no-scrollbar">
        {messages.map((msg) => (
          <div key={msg.id} className={cn("flex flex-col max-w-[80%]", msg.sender === myId ? "ml-auto items-end" : "items-start")}>
            <div className={cn("p-3 rounded-2xl text-sm shadow-md", msg.sender === myId ? "bg-indigo-600 text-white" : "bg-neutral-800 text-neutral-200")}>{msg.text}</div>
            <span className="text-[10px] text-gray-500 mt-1">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        ))}
        <div ref={chatEndRef} />
      </main>

      <footer className="absolute bottom-0 left-0 right-0 p-4 glass bg-black/40 border-t border-white/10 z-10">
        <div className="flex items-center gap-3">
            <div className="flex-1 flex items-center bg-black/40 border border-white/10 rounded-2xl px-4 py-2">
                <input 
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
                  placeholder="Send a secure message..."
                  className="w-full bg-transparent text-sm text-white focus:outline-none"
                />
                <button onClick={sendMessage} className="p-1 text-gray-500"><Send size={18} /></button>
            </div>
        </div>
      </footer>

      <AnimatePresence>
        {incomingCall && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md">
                <div className="glass p-8 rounded-3xl text-center border-white/20">
                    <h2 className="text-2xl font-bold mb-4">INCOMING CALL</h2>
                    <div className="flex justify-around gap-4">
                        <button onClick={() => { incomingCall.close(); setIncomingCall(null); }} className="p-5 bg-red-600 rounded-full"><PhoneOff size={28} className="text-white" /></button>
                        <button onClick={answerCall} className="p-5 bg-green-600 rounded-full animate-pulse"><Phone size={28} className="text-white" /></button>
                    </div>
                </div>
            </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(currentCall || isCalling) && (
            <motion.div initial={{ y: -100 }} animate={{ y: 0 }} exit={{ y: -100 }} className="absolute top-0 left-0 right-0 z-40 p-4">
               <div className="glass flex items-center justify-between p-4 rounded-3xl border-white/20 shadow-2xl">
                   <div className="flex items-center gap-3">
                       <div className="w-10 h-10 bg-indigo-500 rounded-full flex items-center justify-center"><Phone size={18} className={isLive ? "" : "animate-bounce"} /></div>
                       <div>
                               <div className="text-sm font-bold">{isLive ? "LIVE CALL" : "DIALING..."}</div>
                               <div className="flex items-center gap-1 mt-1">
                                   <div className="text-[10px] text-gray-400 font-mono italic">NITRO ACTIVE [DEBUG-V2]</div>
                                   {isLive && (
                                       <div className="flex items-center gap-2 ml-2">
                                           <div className="text-[8px] px-1 bg-green-900/40 text-green-400 border border-green-500/20 rounded-sm">SES: {audioActivity > 0 ? "LIVE" : "SILENT"}</div>
                                           <div className="flex gap-1 h-3 items-end bg-black/20 p-1 rounded-sm border border-white/5">
                                               {[1,2,3,4,5].map(i => (
                                                   <div key={i} className="w-1 bg-green-400 rounded-full transition-all duration-75" style={{ height: `${Math.min(100, (audioActivity / 2) * i + 10)}%`, opacity: 0.3 + (audioActivity/200) }} />
                                               ))}
                                           </div>
                                       </div>
                                   )}
                               </div>
                           </div>
                       </div>
                       <button onClick={endCall} className="p-3 bg-red-600 rounded-full text-white"><PhoneOff size={18} /></button>
                   </div>
                </motion.div>
            )}
          </AnimatePresence>

      <audio ref={localAudioRef} autoPlay muted playsInline hidden />
      <audio ref={remoteAudioRef} autoPlay playsInline />
    </div>
  );
}
