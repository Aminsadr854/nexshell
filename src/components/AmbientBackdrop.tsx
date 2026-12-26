import React from "react";

/**
 * Pure-CSS radial/linear gradient backdrop (no SVG or CSS filter: blur).
 * Renders natively in <0.1ms inside WebGL2 Liquid Glass DOM snapshots for silky 120fps motion.
 */
export const AmbientBackdrop: React.FC = () => {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      style={{
        backgroundColor: "#060913",
        backgroundImage:
          "linear-gradient(145deg, #050814 0%, #091024 46%, #0c0d20 100%)",
      }}
    >
      {/* Top-left sky/cyan aurora */}
      <div
        className="absolute -top-[18%] -left-[12%] h-[68vh] w-[62vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 35% 35%, rgba(56, 189, 248, 0.24) 0%, rgba(59, 130, 246, 0.12) 36%, rgba(6, 9, 19, 0) 72%)",
        }}
      />

      {/* Top-right amethyst & indigo aurora */}
      <div
        className="absolute -top-[14%] -right-[10%] h-[66vh] w-[58vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 65% 32%, rgba(168, 85, 247, 0.23) 0%, rgba(99, 102, 241, 0.14) 38%, rgba(6, 9, 19, 0) 72%)",
        }}
      />

      {/* Center-bottom vivid indigo/sky glow behind the floating Frosted GlassTabBar */}
      <div
        className="absolute -bottom-[22%] left-[18%] h-[58vh] w-[64vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 65%, rgba(99, 102, 241, 0.26) 0%, rgba(14, 165, 233, 0.13) 42%, rgba(6, 9, 19, 0) 74%)",
        }}
      />

      {/* Subtle emerald accent bottom-left */}
      <div
        className="absolute -bottom-[14%] -left-[8%] h-[46vh] w-[42vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 35% 65%, rgba(16, 185, 129, 0.14) 0%, rgba(6, 9, 19, 0) 68%)",
        }}
      />
    </div>
  );
};
