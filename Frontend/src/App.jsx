import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, NavLink, Link, useNavigate, Navigate } from 'react-router-dom';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { jwtDecode } from 'jwt-decode';
import { Upload, Activity, Users, Map, Play, Pause, CheckCircle2, Shield, ArrowRight, Cpu, Radar, LogOut, Sparkles } from 'lucide-react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "YOUR_GOOGLE_CLIENT_ID";

const PLAYERS = [
  { id: 7, name: 'Player #7 (Left Wing)', team: 'Team A (Red)', topSpeed: 31.4, distance: 10.8, passes: 42, sprints: 28, zone: 'Left Attacking Flank' },
  { id: 10, name: 'Player #10 (Center Mid)', team: 'Team A (Red)', topSpeed: 28.9, distance: 11.6, passes: 68, sprints: 19, zone: 'Central Midfield Box' },
  { id: 9, name: 'Player #9 (Striker)', team: 'Team B (Blue)', topSpeed: 32.1, distance: 9.7, passes: 24, sprints: 31, zone: 'Opponent Penalty Area' },
  { id: 4, name: 'Player #4 (Center Back)', team: 'Team B (Blue)', topSpeed: 27.5, distance: 9.4, passes: 55, sprints: 14, zone: 'Defensive Third' },
];

function LandingPage({ user }) {
  return (
    <div className="landing-wrapper">
      <nav className="landing-nav">
        <Link to="/" className="brand-logo">
          <div className="brand-icon"><Shield size={22} color="#fff" /></div>
          <span style={{ fontSize: '1.3rem', fontWeight: 800 }}>OmniSport AI</span>
        </Link>
        <div style={{ display: 'flex', gap: '12px' }}>
          {user ? (
            <Link to="/upload" className="btn-primary">Open Studio <ArrowRight size={18} /></Link>
          ) : (
            <Link to="/login" className="btn-primary">Sign In with Google <ArrowRight size={18} /></Link>
          )}
        </div>
      </nav>

      <section className="hero-section">
        <div className="pill-badge">
          <Sparkles size={15} /> Commercially Compliant Football & Futsal AI
        </div>
        <h1 className="hero-title">
          Turn Raw Match Footage Into <span>Pro Tactical Intelligence</span>
        </h1>
        <p className="hero-subtitle">
          Upload standard smartphone or broadcast match videos. OmniSport AI tracks every athlete, maps 2D pitch coordinates, and calculates sprint metrics across 11-a-side, 7-a-side, and 5-a-side futsal courts.
        </p>

        <div className="hero-actions">
          <Link to={user ? "/upload" : "/login"} className="btn-primary" style={{ padding: '14px 28px', fontSize: '1.05rem' }}>
            {user ? 'Launch Analysis Workspace' : 'Get Started Free'} <ArrowRight size={18} />
          </Link>
          <a href="#features" className="btn-secondary" style={{ padding: '14px 28px', fontSize: '1.05rem' }}>
            Explore Architecture
          </a>
        </div>

        <div id="features" className="feature-grid">
          <div className="glass-card">
            <Cpu size={28} color="#10b981" style={{ marginBottom: '14px' }} />
            <h3 style={{ marginBottom: '8px' }}>Multi-Object AI Tracking</h3>
            <p style={{ color: '#94a3b8', fontSize: '0.92rem' }}>
              Powered by Apache 2.0 computer vision models to detect players and ball trajectories without restrictive licensing.
            </p>
          </div>
          <div className="glass-card">
            <Radar size={28} color="#38bdf8" style={{ marginBottom: '14px' }} />
            <h3 style={{ marginBottom: '8px' }}>2D Homography Mini-Map</h3>
            <p style={{ color: '#94a3b8', fontSize: '0.92rem' }}>
              Transforms angled sideline camera feeds into a calibrated top-down tactical radar for 11v11, 7v7, and 5v5 futsal.
            </p>
          </div>
          <div className="glass-card">
            <Activity size={28} color="#f59e0b" style={{ marginBottom: '14px' }} />
            <h3 style={{ marginBottom: '8px' }}>Workload & Heatmaps</h3>
            <p style={{ color: '#94a3b8', fontSize: '0.92rem' }}>
              Compare top sprint speeds, total distance covered, and spatial heat zones side-by-side for every player.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function LoginPage({ setUser }) {
  const navigate = useNavigate();

  const handleGoogleSuccess = (credentialResponse) => {
    const decoded = jwtDecode(credentialResponse.credential);
    const userData = {
      name: decoded.name,
      email: decoded.email,
      picture: decoded.picture,
    };
    localStorage.setItem('omnisport_user', JSON.stringify(userData));
    setUser(userData);
    navigate('/upload');
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand-icon" style={{ margin: '0 auto 20px', width: '52px', height: '52px' }}>
          <Shield size={28} color="#fff" />
        </div>
        <h2 style={{ fontSize: '1.65rem', fontWeight: 800, marginBottom: '8px' }}>Welcome to OmniSport AI</h2>
        <p style={{ color: '#94a3b8', fontSize: '0.95rem' }}>
          Sign in with your Google account to access your match analysis studio and tactical dashboard.
        </p>

        <div className="google-btn-wrapper">
          <GoogleLogin
            onSuccess={handleGoogleSuccess}
            onError={() => alert("Google Sign-In failed. Check your VITE_GOOGLE_CLIENT_ID in frontend/.env")}
            theme="filled_black"
            size="large"
            shape="pill"
            text="continue_with"
          />
        </div>

        <Link to="/" style={{ color: '#94a3b8', fontSize: '0.88rem', textDecoration: 'none' }}>
          ← Back to Home Page
        </Link>
      </div>
    </div>
  );
}
function UploadPage({ pitchFormat, setPitchFormat, setVideoName, setAnalysisResult }) {
  const navigate = useNavigate();
  const [selectedFile, setSelectedFile] = useState(null);
  const [processing, setProcessing] = useState(false);

  const handleAnalyze = async () => {
    if (!selectedFile) {
      alert("Please click the upload box and select your .mp4 video file first!");
      return;
    }
    setProcessing(true);
    setVideoName(selectedFile.name);

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("pitch_format", pitchFormat);

    try {
      const response = await fetch("http://localhost:8000/analyze", {
        method: "POST",
        body: formData,
      });
      if (!response.ok) throw new Error("Backend analysis failed");
      const data = await response.json();
      setAnalysisResult(data);
      navigate("/dashboard");
    } catch (err) {
      alert("Could not reach FastAPI backend. Make sure uvicorn is running on port 8000.");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h2>Video Ingestion & Pitch Calibration</h2>
        <p>Select your match format and upload raw smartphone or broadcast footage (.mp4).</p>
      </div>

      <div className="card" style={{ maxWidth: '680px' }}>
        <label style={{ fontWeight: 600 }}>1. Select Pitch / Court Format (Homography Scaling)</label>
        <select value={pitchFormat} onChange={(e) => setPitchFormat(e.target.value)}>
          <option value="11-a-side Football (105m × 68m)">11-a-side Standard Football (105m × 68m)</option>
          <option value="7-a-side Football (60m × 40m)">7-a-side Mini Football (60m × 40m)</option>
          <option value="5-a-side Futsal (40m × 20m)">5-a-side Futsal Court (40m × 20m)</option>
        </select>

        <label className="upload-zone" style={{ display: 'block' }}>
          <input
            type="file"
            accept="video/mp4,video/*"
            style={{ display: 'none' }}
            onChange={(e) => setSelectedFile(e.target.files[0])}
          />
          <Upload size={38} color="#10b981" style={{ marginBottom: '12px' }} />
          <h3>Click to browse and select an .mp4 match clip</h3>
          <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginTop: '6px' }}>
            Selected file: <strong style={{ color: '#fff' }}>{selectedFile ? selectedFile.name : "None selected yet"}</strong>
          </p>
        </label>

        <button className="btn-primary" onClick={handleAnalyze} disabled={processing}>
          {processing ? 'Processing Video with YOLOX...' : 'Run Real AI Tracking Analysis →'}
        </button>
      </div>
    </div>
  );
}

function DashboardPage({ pitchFormat, videoName, analysisResult }) {
  const [isPlaying, setIsPlaying] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [isPlaying]);

  const offset = (tick % 4) * 5;

  return (
    <div>
      <div className="page-header">
        <h2>Match Analysis & 2D Tactical Radar</h2>
        <p>Active Stream: <strong>{videoName}</strong> • Scaled to <strong>{pitchFormat}</strong></p>
      </div>

      <div className="grid-3">
        <div className="card">
          <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>AI Detection Engine</span>
          <h3 style={{ color: '#10b981', marginTop: '4px' }}>YOLOX + Multi-Tracker</h3>
        </div>
        <div className="card">
          <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Unique Athletes Tracked</span>
          <h3 style={{ marginTop: '4px' }}>
            {analysisResult ? `${analysisResult.players_detected} Players` : 'Red 54% — 46% Blue'}
          </h3>
        </div>
        <div className="card">
          <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Frames Processed</span>
          <h3 style={{ marginTop: '4px' }}>
            {analysisResult ? `${analysisResult.frames_processed} Frames` : '142 Passes'}
          </h3>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
            <strong>Annotated Video Feed</strong>
            {!analysisResult?.video_url && (
              <button
                onClick={() => setIsPlaying(!isPlaying)}
                style={{ background: '#1e293b', color: '#fff', border: 'none', padding: '4px 12px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                {isPlaying ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}
              </button>
            )}
          </div>

          {analysisResult?.video_url ? (
            <video src={analysisResult.video_url} controls autoPlay loop style={{ width: '100%', height: '310px', borderRadius: '10px', background: '#000' }} />
          ) : (
            <div style={{ height: '310px', background: '#030712', borderRadius: '10px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', border: '1px solid #1e293b', padding: '20px', textAlign: 'center' }}>
              <CheckCircle2 size={40} color="#10b981" style={{ marginBottom: '10px' }} />
              <p style={{ fontWeight: 600 }}>Upload a match clip on Upload & Setup to stream AI tracking</p>
            </div>
          )}
        </div>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
            <strong>2D Tactical Mini-Map Radar</strong>
            <span style={{ fontSize: '0.82rem', color: '#10b981' }}>● Live Sync</span>
          </div>
          <div className="pitch">
            <div className="player-dot team-a" style={{ top: `${30 + offset}%`, left: `${25 + offset}%` }}>7</div>
            <div className="player-dot team-a" style={{ top: `${60 - offset}%`, left: `${45 + offset}%` }}>10</div>
            <div className="player-dot team-a" style={{ top: '45%', left: '20%' }}>4</div>
            <div className="player-dot team-b" style={{ top: `${35 + offset}%`, left: `${70 - offset}%` }}>9</div>
            <div className="player-dot team-b" style={{ top: `${65 - offset}%`, left: `${60 - offset}%` }}>8</div>
            <div className="ball-dot" style={{ top: `${42 + offset}%`, left: `${50 + offset}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ComparisonPage() {
  const [p1Id, setP1Id] = useState(7);
  const [p2Id, setP2Id] = useState(9);
  const player1 = PLAYERS.find((p) => p.id === Number(p1Id));
  const player2 = PLAYERS.find((p) => p.id === Number(p2Id));

  const renderStat = (label, val1, val2, unit) => (
    <div className="stat-row">
      <div className="stat-labels">
        <span style={{ color: '#ef4444', fontWeight: 600 }}>{val1} {unit}</span>
        <span style={{ color: '#94a3b8' }}>{label}</span>
        <span style={{ color: '#3b82f6', fontWeight: 600 }}>{val2} {unit}</span>
      </div>
      <div className="bar-track">
        <div style={{ width: `${(val1 / (val1 + val2)) * 100}%`, backgroundColor: '#ef4444' }} />
        <div style={{ width: `${(val2 / (val1 + val2)) * 100}%`, backgroundColor: '#3b82f6' }} />
      </div>
    </div>
  );

  return (
    <div>
      <div className="page-header">
        <h2>Side-by-Side Player Comparison Deck</h2>
        <p>Select any two tracked athletes to contrast physical workload and match actions.</p>
      </div>
      <div className="grid-2">
        <div className="card">
          <label style={{ color: '#ef4444', fontWeight: 600 }}>Athlete A</label>
          <select value={p1Id} onChange={(e) => setP1Id(e.target.value)}>
            {PLAYERS.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.team}</option>)}
          </select>
        </div>
        <div className="card">
          <label style={{ color: '#3b82f6', fontWeight: 600 }}>Athlete B</label>
          <select value={p2Id} onChange={(e) => setP2Id(e.target.value)}>
            {PLAYERS.map((p) => <option key={p.id} value={p.id}>{p.name} — {p.team}</option>)}
          </select>
        </div>
      </div>
      <div className="card">
        <h3 style={{ marginBottom: '20px' }}>Head-to-Head Performance Breakdown</h3>
        {renderStat('Top Sprint Speed', player1.topSpeed, player2.topSpeed, 'km/h')}
        {renderStat('Total Distance Covered', player1.distance, player2.distance, 'km')}
        {renderStat('Completed Passes', player1.passes, player2.passes, '')}
        {renderStat('High-Intensity Sprints', player1.sprints, player2.sprints, '')}
      </div>
    </div>
  );
}

function HeatmapsPage() {
  const [selectedPlayer, setSelectedPlayer] = useState(PLAYERS[0]);

  return (
    <div>
      <div className="page-header">
        <h2>Spatiotemporal Heatmaps & Match Logs</h2>
        <p>Inspect positional density zones and structured match telemetry.</p>
      </div>
      <div className="grid-2">
        <div className="card">
          <strong>Select Athlete Heatmap</strong>
          <select value={selectedPlayer.id} onChange={(e) => setSelectedPlayer(PLAYERS.find(p => p.id === Number(e.target.value)))}>
            {PLAYERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <p style={{ marginTop: '16px', color: '#94a3b8', fontSize: '0.9rem' }}>
            Primary Activity Zone: <strong style={{ color: '#10b981' }}>{selectedPlayer.zone}</strong>
          </p>
          <div className="pitch" style={{ marginTop: '16px', height: '220px' }}>
            <div style={{
              position: 'absolute',
              top: selectedPlayer.id % 2 === 0 ? '25%' : '15%',
                            left: selectedPlayer.id === 9 ? '65%' : '35%',
              width: '130px',
              height: '130px',
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(250,204,21,0.4) 50%, transparent 75%)',
              filter: 'blur(8px)'
            }} />
          </div>
        </div>

        <div className="card">
          <strong>Logged Telemetry Summary</strong>
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Distance</th>
                <th>Top Speed</th>
                <th>Passes</th>
              </tr>
            </thead>
            <tbody>
              {PLAYERS.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.distance} km</td>
                  <td>{p.topSpeed} km/h</td>
                  <td>{p.passes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DashboardShell({ user, onLogout, pitchFormat, children }) {
  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="layout">
      <aside className="sidebar">
        <Link to="/" className="brand" style={{ textDecoration: 'none' }}>
          <div className="brand-icon" style={{ width: '34px', height: '34px' }}>
            <Shield size={18} color="#fff" />
          </div>
          <h1>OmniSport AI</h1>
        </Link>

        <NavLink to="/upload" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Upload size={18} /> Upload & Setup
        </NavLink>
        <NavLink to="/dashboard" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Activity size={18} /> Tactical Radar
        </NavLink>
        <NavLink to="/compare" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Users size={18} /> Player Comparison
        </NavLink>
        <NavLink to="/heatmaps" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
          <Map size={18} /> Spatial Heatmaps
        </NavLink>

        <div className="user-profile-box">
          <div className="badge-format">
            Active Pitch Mode:
            <strong>{pitchFormat}</strong>
          </div>
          <div className="user-info">
            <img
  src={user.picture}
  alt={user.name}
  referrerPolicy="no-referrer"
  className="user-avatar"
  onError={(e) => {
    e.target.onerror = null;
    e.target.src = `https://ui-avatars.com{encodeURIComponent(user.name)}&background=10b981&color=fff`;
  }}
/>

          
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                {user.name}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Coach Account</div>
            </div>
          </div>
          <button onClick={onLogout} className="btn-secondary" style={{ width: '100%', justifyContent: 'center', padding: '8px' }}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </aside>
      <main className="main-content">{children}</main>
    </div>
  );
}
export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('omnisport_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [pitchFormat, setPitchFormat] = useState('5-a-side Futsal (40m × 20m)');
  const [videoName, setVideoName] = useState('kathmandu_futsal_match.mp4');
  const [analysisResult, setAnalysisResult] = useState(null);

  const handleLogout = () => {
    localStorage.removeItem('omnisport_user');
    setUser(null);
  };

  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <Router>
        <Routes>
          <Route path="/" element={<LandingPage user={user} />} />
          <Route path="/login" element={<LoginPage setUser={setUser} />} />
          <Route path="/upload" element={
            <DashboardShell user={user} onLogout={handleLogout} pitchFormat={pitchFormat}>
              <UploadPage pitchFormat={pitchFormat} setPitchFormat={setPitchFormat} setVideoName={setVideoName} setAnalysisResult={setAnalysisResult} />
            </DashboardShell>
          } />
          <Route path="/dashboard" element={
            <DashboardShell user={user} onLogout={handleLogout} pitchFormat={pitchFormat}>
              <DashboardPage pitchFormat={pitchFormat} videoName={videoName} analysisResult={analysisResult} />
            </DashboardShell>
          } />
          <Route path="/compare" element={
            <DashboardShell user={user} onLogout={handleLogout} pitchFormat={pitchFormat}>
              <ComparisonPage />
            </DashboardShell>
          } />
          <Route path="/heatmaps" element={
            <DashboardShell user={user} onLogout={handleLogout} pitchFormat={pitchFormat}>
              <HeatmapsPage />
            </DashboardShell>
          } />
        </Routes>
      </Router>
    </GoogleOAuthProvider>
  );
}

