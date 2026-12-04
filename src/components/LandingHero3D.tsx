import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BedDouble,
  CheckCircle2,
  ChefHat,
  Lock,
  Pause,
  Play,
  Receipt,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type { LandingConfig } from '../config/landingConfig';

interface LandingHero3DProps {
  config: LandingConfig;
}

type SceneId = 'front-office' | 'fb-kds' | 'finance' | 'guest-portal';

const SCENES: { id: SceneId; label: string; tag: string; icon: React.ElementType }[] = [
  { id: 'front-office', label: 'Front Office', tag: 'PMS & Room Rack', icon: BedDouble },
  { id: 'fb-kds', label: 'F&B & KDS', tag: 'Live Kitchen Stream', icon: ChefHat },
  { id: 'finance', label: 'Finance & VAT', tag: 'ERCA & Chapa Sync', icon: Receipt },
  { id: 'guest-portal', label: 'Guest Portal', tag: 'Mobile Check-In', icon: Smartphone },
];

export const LandingHero3D: React.FC<LandingHero3DProps> = ({ config }) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0, tx: 0, ty: 0 });

  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [pulseTick, setPulseTick] = useState(0);

  // Auto-advance live product reel when playing
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setSceneIdx((i) => (i + 1) % SCENES.length);
    }, 4500);
    return () => clearInterval(id);
  }, [playing]);

  // Subtle live telemetry ticker
  useEffect(() => {
    const id = setInterval(() => {
      setPulseTick((t) => (t + 1) % 60);
    }, 1800);
    return () => clearInterval(id);
  }, []);

  // Interactive 3D Canvas: architectural perspective grid + floating 3D nodes + orbital rings
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;

    const particles = Array.from({ length: 64 }, () => ({
      x: (Math.random() - 0.5) * 2.2,
      y: (Math.random() - 0.5) * 1.6,
      z: Math.random() * 1.8 + 0.2,
      r: Math.random() * 1.8 + 0.7,
      speed: Math.random() * 0.0022 + 0.0008,
      amber: Math.random() > 0.35,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let time = 0;
    const render = () => {
      time += 0.012;
      const p = pointerRef.current;
      p.x += (p.tx - p.x) * 0.06;
      p.y += (p.ty - p.y) * 0.06;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + p.x * 45;
      const cy = height * 0.48 + p.y * 30;

      // Ambient radial glow
      const glow = ctx.createRadialGradient(cx, cy * 0.85, 20, cx, cy, Math.max(width, height) * 0.65);
      glow.addColorStop(0, 'rgba(251, 191, 36, 0.13)');
      glow.addColorStop(0.45, 'rgba(99, 102, 241, 0.05)');
      glow.addColorStop(1, 'rgba(9, 13, 22, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // 3D Perspective Floor Grid
      const horizonY = height * 0.56 + p.y * 24;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;

      const cols = 18;
      for (let i = -cols; i <= cols; i++) {
        const bx = cx + i * (width / 10);
        const tx = cx + i * 26;
        ctx.beginPath();
        ctx.moveTo(tx, horizonY);
        ctx.lineTo(bx, height + 20);
        ctx.stroke();
      }

      const rows = 10;
      const flowOffset = (time * 0.35) % 1;
      for (let j = 0; j < rows; j++) {
        const t = (j + flowOffset) / rows;
        const y = horizonY + Math.pow(t, 2.1) * (height - horizonY + 20);
        ctx.strokeStyle = `rgba(251, 191, 36, ${0.015 + t * 0.055})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.restore();

      // 3D Orbital Rings
      ctx.save();
      ctx.translate(cx, cy * 0.82);
      for (let r = 0; r < 2; r++) {
        ctx.save();
        ctx.rotate(time * (r === 0 ? 0.18 : -0.13) + p.x * 0.35);
        ctx.scale(1, 0.36 + r * 0.12);
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(width, height) * (0.28 + r * 0.11), 0, Math.PI * 2);
        ctx.strokeStyle = r === 0 ? 'rgba(251, 191, 36, 0.14)' : 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Depth-projected 3D particles
      for (const pt of particles) {
        pt.z -= pt.speed;
        if (pt.z <= 0.15) pt.z = 2.0;

        const scale = 1 / pt.z;
        const sx = cx + (pt.x * width * 0.42 - p.x * 60) * scale;
        const sy = cy + (pt.y * height * 0.42 - p.y * 40) * scale;

        if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) continue;

        const alpha = Math.min(0.85, Math.max(0.08, (2.0 - pt.z) * 0.45));
        ctx.beginPath();
        ctx.arc(sx, sy, pt.r * scale * 0.9, 0, Math.PI * 2);
        ctx.fillStyle = pt.amber
          ? `rgba(251, 191, 36, ${alpha})`
          : `rgba(226, 232, 240, ${alpha * 0.65})`;
        ctx.fill();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = sectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    pointerRef.current.tx = nx;
    pointerRef.current.ty = ny;
    setTilt({
      rx: Number((-ny * 5.5).toFixed(2)),
      ry: Number((nx * 7).toFixed(2)),
    });
  };

  const handlePointerLeave = () => {
    pointerRef.current.tx = 0;
    pointerRef.current.ty = 0;
    setTilt({ rx: 0, ry: 0 });
  };

  const activeScene = SCENES[sceneIdx];
  const occupancyPct = (84.2 + (pulseTick % 4) * 0.4).toFixed(1);

  return (
    <section
      ref={sectionRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative overflow-hidden min-h-[calc(100vh-4rem)] flex flex-col justify-center py-12 sm:py-16 border-b border-white/[0.06]"
    >
      {/* Living 3D Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      <div className="relative z-10 max-w-full w-full px-4 sm:px-6 grid grid-cols-1 xl:grid-cols-12 gap-10 xl:gap-8 items-center">
        {/* Left: Editorial Copy & Actions */}
        <div className="xl:col-span-6 text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/10 border border-amber-400/25 text-amber-300 text-[11px] font-mono uppercase tracking-[0.16em] mb-6">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            <span>{config.heroBadge}</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-serif font-semibold tracking-tight text-white leading-[1.08]">
            {config.heroTitle}
          </h1>

          <p className="mt-5 text-base sm:text-lg text-slate-300/90 max-w-2xl leading-relaxed">
            {config.heroSubtitle}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            <a
              href={config.subscribeEnabled ? '#subscribe' : '#contact'}
              className="px-6 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-sm rounded-lg transition inline-flex items-center gap-2 shadow-lg shadow-amber-500/20"
            >
              {config.heroPrimaryCta} <ArrowRight size={15} />
            </a>
            <Link
              to="/login?demo=1"
              className="px-6 py-3 bg-white/[0.06] hover:bg-white/[0.11] text-white border border-white/15 font-medium text-sm rounded-lg transition inline-flex items-center gap-2 backdrop-blur-sm"
            >
              <Sparkles size={15} className="text-amber-400" />
              Try Live Demo
            </Link>
            <a
              href="#pricing"
              className="px-4 py-3 text-slate-300 hover:text-white font-medium text-sm transition"
            >
              {config.heroSecondaryCta}
            </a>
          </div>

          {config.heroStats.length > 0 && (
            <div className="mt-10 pt-8 border-t border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 gap-5">
              {config.heroStats.map((stat, idx) => (
                <div key={`${stat.label}-${idx}`}>
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">
                    {stat.label}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-white">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Interactive 3D-Perspective Living Workspace Reel */}
        <div className="xl:col-span-6" style={{ perspective: '1200px' }}>
          <div
            className="rounded-2xl border border-white/15 bg-[#0C1220]/90 backdrop-blur-xl shadow-2xl shadow-black/70 overflow-hidden transition-transform duration-200 ease-out"
            style={{
              transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transformStyle: 'preserve-3d',
            }}
          >
            {/* Window Bar + Live Reel Controls */}
            <div className="px-4 py-3 border-b border-white/[0.08] bg-white/[0.025] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500/75" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400/75" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/75" />
                <div className="ml-2 px-2.5 py-1 rounded-md bg-black/40 border border-white/[0.08] text-[11px] font-mono text-slate-300 flex items-center gap-1.5">
                  <Lock size={10} className="text-emerald-400" />
                  <span>yourhotel.seledabet.com</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-mono text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  LIVE
                </span>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause live preview' : 'Play live preview'}
                  className="p-1.5 rounded-md bg-white/[0.05] hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white cursor-pointer transition"
                >
                  {playing ? <Pause size={12} /> : <Play size={12} />}
                </button>
              </div>
            </div>

            {/* Scene Selector Strip */}
            <div className="px-4 pt-3 flex flex-wrap gap-1.5">
              {SCENES.map((scene, idx) => {
                const Icon = scene.icon;
                const active = idx === sceneIdx;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => {
                      setSceneIdx(idx);
                      setPlaying(false);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                      active
                        ? 'bg-amber-400 text-slate-950 font-semibold'
                        : 'bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon size={13} />
                    <span>{scene.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Scene Canvas */}
            <div className="p-5 min-h-[270px] flex flex-col justify-between">
              {activeScene.id === 'front-office' && (
                <div className="space-y-4 animate-fade-in">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/[0.08]">
                      <div className="text-[11px] text-slate-400">Occupancy</div>
                      <div className="mt-1 text-xl font-bold text-white tabular-nums">{occupancyPct}%</div>
                      <div className="mt-2 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-emerald-400 rounded-full transition-all duration-700" style={{ width: `${occupancyPct}%` }} />
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/[0.08]">
                      <div className="text-[11px] text-slate-400">Arrivals Today</div>
                      <div className="mt-1 text-xl font-bold text-white">18 / 22</div>
                      <div className="text-[11px] text-amber-300 mt-1">4 VIPs pre-assigned</div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.035] border border-white/[0.08]">
                      <div className="text-[11px] text-slate-400">RevPAR</div>
                      <div className="mt-1 text-xl font-bold text-white">7,340 ETB</div>
                      <div className="text-[11px] text-emerald-400 mt-1">+11.4% WoW</div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-white/[0.025] border border-white/[0.08]">
                    <div className="flex items-center justify-between text-xs mb-3">
                      <span className="font-semibold text-white">Live Room Rack</span>
                      <span className="font-mono text-[11px] text-slate-400">HK & Front Office Synced</span>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                      {[
                        { num: '101', label: 'Occupied', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
                        { num: '102', label: 'Ready', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-300' },
                        { num: '103', label: 'Inspect', cls: 'bg-amber-400/15 border-amber-400/30 text-amber-300' },
                        { num: '201', label: 'VIP', cls: 'bg-purple-500/15 border-purple-500/30 text-purple-300' },
                        { num: '202', label: 'Occupied', cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
                        { num: '301', label: 'Ready', cls: 'bg-sky-500/15 border-sky-500/30 text-sky-300' },
                      ].map((rm) => (
                        <div key={rm.num} className={`p-2 rounded-lg border text-center ${rm.cls}`}>
                          <div className="text-xs font-mono font-bold">{rm.num}</div>
                          <div className="text-[10px] opacity-90">{rm.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeScene.id === 'fb-kds' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 animate-fade-in">
                  {[
                    { title: 'Table 04 · Terrace', items: ['2× Special Tibs', '1× Honey Tej'], status: 'Preparing · 4m', cls: 'text-amber-300 bg-amber-400/15 border-amber-400/30' },
                    { title: 'Room 201 · Dining', items: ['1× Club Sandwich', '2× Macchiato'], status: 'Fired to KDS', cls: 'text-sky-300 bg-sky-500/15 border-sky-500/30' },
                    { title: 'Table 11 · Lounge', items: ['2× Nile Perch', '2× Fresh Mango'], status: 'Ready to Serve', cls: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30' },
                  ].map((t) => (
                    <div key={t.title} className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] flex flex-col justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-white">{t.title}</div>
                        <ul className="mt-2.5 space-y-1.5 text-xs text-slate-300">
                          {t.items.map((it) => (
                            <li key={it} className="flex items-center gap-1.5">
                              <span className="w-1 h-1 rounded-full bg-amber-400" />
                              {it}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <span className={`px-2 py-1 rounded-md border text-[10px] font-mono font-semibold w-fit ${t.cls}`}>
                        {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {activeScene.id === 'finance' && (
                <div className="space-y-3 animate-fade-in">
                  <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">Automated General Ledger & ERCA VAT</span>
                      <span className="text-[10px] font-mono text-emerald-300">Chapa · ArifPay · Telebirr</span>
                    </div>
                    {[
                      { acct: '1010 · Cash & Clearing (Telebirr / Chapa)', dr: '148,500 ETB', cr: '—' },
                      { acct: '4000 · Rooms & F&B Revenue', dr: '—', cr: '129,130 ETB' },
                      { acct: '2150 · Output VAT Payable (15% ERCA)', dr: '—', cr: '19,370 ETB' },
                    ].map((row) => (
                      <div key={row.acct} className="grid grid-cols-12 text-xs py-2 px-3 rounded-lg bg-black/35 border border-white/[0.05]">
                        <span className="col-span-6 text-slate-300 truncate">{row.acct}</span>
                        <span className="col-span-3 text-right font-mono text-emerald-300">{row.dr}</span>
                        <span className="col-span-3 text-right font-mono text-amber-300">{row.cr}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeScene.id === 'guest-portal' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 animate-fade-in">
                  {[
                    { step: '01 · BOOK', title: 'Direct Engine', desc: 'Commission-free room booking with instant Chapa & Telebirr checkout.' },
                    { step: '02 · CHECK-IN', title: 'Digital Key', desc: 'Pre-arrival mobile check-in, room key issuance, and live folio.' },
                    { step: '03 · IN-STAY', title: 'One-Tap Service', desc: 'Room service, spa, and housekeeping requests synced to staff.' },
                  ].map((card) => (
                    <div key={card.step} className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                      <div className="text-[10px] font-mono text-amber-300 font-bold">{card.step}</div>
                      <div className="mt-1.5 text-sm font-semibold text-white">{card.title}</div>
                      <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{card.desc}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Bottom Reel Footer */}
              <div className="mt-4 pt-3 border-t border-white/[0.07] flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 size={12} className="text-emerald-400" />
                  <span>{activeScene.tag} · Move cursor to tilt in 3D</span>
                </span>
                <Link to="/login?demo=1" className="font-semibold text-amber-300 hover:text-amber-200 transition">
                  Open Full Workspace →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
