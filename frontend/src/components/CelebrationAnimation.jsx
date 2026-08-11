import React, { useEffect, useRef } from "react";
import { Sparkles, Trophy, Rocket, CheckCircle, PartyPopper } from "lucide-react";

const CELEBRATION_STYLES = `
@keyframes ocCelebrateFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes ocCelebratePop {
  0% { transform: scale(0.65) translateY(20px); opacity: 0; }
  60% { transform: scale(1.05) translateY(-4px); opacity: 1; }
  100% { transform: scale(1) translateY(0); opacity: 1; }
}
@keyframes ocCelebrateFloat {
  0%, 100% { transform: translateY(0px) rotate(0deg); }
  50% { transform: translateY(-8px) rotate(3deg); }
}
@keyframes ocGlowPulse {
  0%, 100% { transform: scale(1); opacity: 0.4; }
  50% { transform: scale(1.15); opacity: 0.8; }
}
`;

export default function CelebrationAnimation({
  isOpen,
  onClose,
  title = "Clip Submitted Successfully! 🎉",
  subtitle = "Your clip is live in the campaign. Track your views and climb the leaderboard!",
  badgeLeft = "LIVE RACE",
  badgeRight = "LOCKED IN",
  stat1Label = "Status",
  stat1Value = "Tracking Live",
  stat2Label = "Leaderboard",
  stat2Value = "Rank Updating",
  btnText = "Let's Go! 🚀",
  duration = 3500,
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let animationFrameId;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (canvas) {
        width = canvas.width = window.innerWidth;
        height = canvas.height = window.innerHeight;
      }
    };
    window.addEventListener("resize", handleResize);

    // Particle colors matching OutClipped brand theme
    const colors = [
      "#2CFF05", // Neon green
      "#BF00FF", // Electric purple
      "#00F0FF", // Neon cyan
      "#FFD700", // Gold
      "#FF007F", // Hot pink
      "#FFFFFF", // Pure white
      "#FF6B00", // Neon orange
    ];

    const shapes = ["rect", "circle", "star", "ribbon"];

    class Particle {
      constructor(x, y, angle, speed, color, shape) {
        this.x = x;
        this.y = y;
        this.vx = Math.cos(angle) * speed;
        this.vy = Math.sin(angle) * speed;
        this.gravity = 0.28;
        this.drag = 0.96;
        this.color = color;
        this.shape = shape;
        this.size = Math.random() * 8 + 6;
        this.rotation = Math.random() * 360;
        this.rotationSpeed = (Math.random() - 0.5) * 12;
        this.opacity = 1;
        this.decay = Math.random() * 0.008 + 0.006;
        this.wobble = Math.random() * Math.PI * 2;
        this.wobbleSpeed = Math.random() * 0.1 + 0.05;
      }

      update() {
        this.vx *= this.drag;
        this.vy *= this.drag;
        this.vy += this.gravity;
        this.x += this.vx;
        this.y += this.vy;
        this.rotation += this.rotationSpeed;
        this.wobble += this.wobbleSpeed;
        this.opacity -= this.decay;
      }

      draw(context) {
        if (this.opacity <= 0) return;
        context.save();
        context.globalAlpha = Math.max(0, this.opacity);
        context.translate(this.x + Math.sin(this.wobble) * 4, this.y);
        context.rotate((this.rotation * Math.PI) / 180);

        context.fillStyle = this.color;
        context.strokeStyle = this.color;

        if (this.shape === "rect") {
          context.fillRect(-this.size / 2, -this.size / 2, this.size, this.size * 0.6);
        } else if (this.shape === "circle") {
          context.beginPath();
          context.arc(0, 0, this.size / 2, 0, Math.PI * 2);
          context.fill();
        } else if (this.shape === "ribbon") {
          context.fillRect(-this.size * 0.8, -this.size * 0.3, this.size * 1.6, this.size * 0.4);
        } else if (this.shape === "star") {
          context.beginPath();
          for (let i = 0; i < 5; i++) {
            context.lineTo(
              Math.cos(((18 + i * 72) * Math.PI) / 180) * this.size,
              -Math.sin(((18 + i * 72) * Math.PI) / 180) * this.size
            );
            context.lineTo(
              Math.cos(((54 + i * 72) * Math.PI) / 180) * (this.size / 2),
              -Math.sin(((54 + i * 72) * Math.PI) / 180) * (this.size / 2)
            );
          }
          context.closePath();
          context.fill();
        }

        context.restore();
      }
    }

    let particles = [];

    // Helper to spawn a burst
    const spawnBurst = (originX, originY, count = 40, spreadAngle = -Math.PI / 2, spreadWidth = Math.PI / 2.2) => {
      for (let i = 0; i < count; i++) {
        const angle = spreadAngle + (Math.random() - 0.5) * spreadWidth;
        const speed = Math.random() * 18 + 10;
        const color = colors[Math.floor(Math.random() * colors.length)];
        const shape = shapes[Math.floor(Math.random() * shapes.length)];
        particles.push(new Particle(originX, originY, angle, speed, color, shape));
      }
    };

    // Cannon wave 1: Bottom corners
    spawnBurst(width * 0.15, height * 0.85, 45, -Math.PI / 3, Math.PI / 3);
    spawnBurst(width * 0.85, height * 0.85, 45, (-Math.PI * 2) / 3, Math.PI / 3);
    spawnBurst(width * 0.5, height * 0.6, 50, -Math.PI / 2, Math.PI);

    // Wave 2 after 250ms
    const timer1 = setTimeout(() => {
      spawnBurst(width * 0.3, height * 0.8, 35, -Math.PI / 2.5, Math.PI / 2.5);
      spawnBurst(width * 0.7, height * 0.8, 35, -Math.PI / 1.7, Math.PI / 2.5);
    }, 250);

    // Wave 3 after 600ms
    const timer2 = setTimeout(() => {
      spawnBurst(width * 0.5, height * 0.5, 40, -Math.PI / 2, Math.PI * 1.5);
    }, 600);

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      particles = particles.filter((p) => p.opacity > 0);
      particles.forEach((p) => {
        p.update();
        p.draw(ctx);
      });

      if (particles.length > 0) {
        animationFrameId = requestAnimationFrame(render);
      }
    };

    render();

    const autoCloseTimer = setTimeout(() => {
      if (onClose) onClose();
    }, duration);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener("resize", handleResize);
      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(autoCloseTimer);
    };
  }, [isOpen, duration, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      style={{ animation: "ocCelebrateFadeIn 0.25s ease-out forwards" }}
      onClick={onClose}
      data-testid="clip-celebration-animation"
    >
      <style>{CELEBRATION_STYLES}</style>
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-[101] w-full h-full"
      />

      <div
        className="relative z-[102] max-w-md w-full bg-[#111111] text-white rounded-2xl p-6 sm:p-8 text-center cursor-default"
        onClick={(e) => e.stopPropagation()}
        style={{
          border: "3px solid #2CFF05",
          boxShadow: "0 20px 40px rgba(0,0,0,0.8), 0 0 35px rgba(44,255,5,0.4)",
          animation: "ocCelebratePop 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards",
        }}
      >
        {/* Floating Sparkles & Badges */}
        {badgeRight && (
          <div className="absolute -top-6 -right-4 bg-[#BF00FF] text-white px-3 py-1 rounded-full text-xs font-mono font-black uppercase tracking-widest border-2 border-black flex items-center gap-1.5 shadow-lg transform rotate-6 animate-bounce">
            <Sparkles size={13} className="text-[#FFD700]" />
            <span>{badgeRight}</span>
          </div>
        )}

        {badgeLeft && (
          <div className="absolute -top-5 -left-3 bg-[#2CFF05] text-black px-3 py-1 rounded-full text-xs font-mono font-black uppercase tracking-widest border-2 border-black flex items-center gap-1.5 shadow-lg transform -rotate-6">
            <Rocket size={13} />
            <span>{badgeLeft}</span>
          </div>
        )}

        {/* Central Animated Icon with glowing ripple */}
        <div className="relative mx-auto mb-4 w-20 h-20 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-[#2CFF05]/20 animate-ping" />
          <div className="absolute inset-0 rounded-full bg-[#BF00FF]/30 blur-md" />
          <div className="relative w-20 h-20 rounded-full bg-gradient-to-tr from-[#2CFF05] to-[#00F0FF] border-2 border-black flex items-center justify-center shadow-inner">
            <CheckCircle size={44} className="text-black stroke-[2.5]" />
          </div>
        </div>

        {/* Title & Message */}
        <h3 className="font-display text-2xl sm:text-3xl font-black tracking-tight text-white mb-2 leading-tight">
          {title}
        </h3>

        <p className="text-gray-300 text-sm font-sans mb-6 leading-relaxed">
          {subtitle}
        </p>

        {/* Stats / Highlight pill */}
        {(stat1Label || stat2Label) && (
          <div className="grid grid-cols-2 gap-3 mb-6 font-mono text-xs">
            {stat1Label && (
              <div className="bg-[#1D1D1D] border border-gray-800 rounded-xl p-2.5 flex flex-col items-center justify-center">
                <span className="text-gray-400 text-[10px] uppercase">{stat1Label}</span>
                <span className="text-[#2CFF05] font-bold mt-0.5 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#2CFF05] animate-pulse"></span>
                  {stat1Value}
                </span>
              </div>
            )}
            {stat2Label && (
              <div className="bg-[#1D1D1D] border border-gray-800 rounded-xl p-2.5 flex flex-col items-center justify-center">
                <span className="text-gray-400 text-[10px] uppercase">{stat2Label}</span>
                <span className="text-[#FFD700] font-bold mt-0.5 flex items-center gap-1">
                  <Trophy size={12} className="text-[#FFD700]" />
                  {stat2Value}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Action Button */}
        <button
          onClick={onClose}
          className="w-full py-3.5 px-6 rounded-xl font-display font-black text-sm tracking-wider uppercase bg-[#2CFF05] text-black border-2 border-black hover:bg-[#25db04] active:scale-[0.98] transition-all shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:translate-x-[2px] hover:translate-y-[2px]"
          data-testid="celebration-dismiss-btn"
        >
          {btnText}
        </button>
      </div>
    </div>
  );
}
