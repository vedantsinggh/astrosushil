import { useEffect, useRef } from 'react';

type Particle = {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  speed: number;
  angle: number;
  spin: number;
  drift: number;
};

export default function Confetti() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#1A6B52', '#E6A817', '#ffffff', '#a7f3d0', '#fcd34d'];
    const particles: Particle[] = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * -canvas.height,
      w: Math.random() * 10 + 4,
      h: Math.random() * 6 + 3,
      color: colors[Math.floor(Math.random() * colors.length)],
      speed: Math.random() * 3 + 1.5,
      angle: Math.random() * 360,
      spin: (Math.random() - 0.5) * 4,
      drift: (Math.random() - 0.5) * 1.5,
    }));
    let animationId = 0;
    let alive = true;
    const draw = () => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach((particle) => {
        context.save();
        context.translate(particle.x, particle.y);
        context.rotate((particle.angle * Math.PI) / 180);
        context.fillStyle = particle.color;
        context.globalAlpha = 0.85;
        context.fillRect(-particle.w / 2, -particle.h / 2, particle.w, particle.h);
        context.restore();
        particle.y += particle.speed;
        particle.x += particle.drift;
        particle.angle += particle.spin;
        if (particle.y > canvas.height) {
          particle.y = -20;
          particle.x = Math.random() * canvas.width;
        }
      });
      if (alive) animationId = requestAnimationFrame(draw);
    };
    draw();
    const timer = setTimeout(() => {
      alive = false;
      cancelAnimationFrame(animationId);
      context.clearRect(0, 0, canvas.width, canvas.height);
    }, 3000);
    return () => {
      alive = false;
      cancelAnimationFrame(animationId);
      clearTimeout(timer);
    };
  }, []);
  return <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-50" />;
}
