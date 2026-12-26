import React from "react";

/**
 * Real-DOM luminous dark cosmos aurora backdrop.
 * Uses pure radial-gradient & linear-gradient <div> layers (no CSS filter: blur or ::before)
 * so Liquid Glass's WebGL2 DOM snapshot reads and genuinely refracts these colors at every rim.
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
      {/* Top-left electric sky/cyan aurora */}
      <div
        className="absolute -top-[18%] -left-[12%] h-[68vh] w-[62vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 35% 35%, rgba(56, 189, 248, 0.26) 0%, rgba(59, 130, 246, 0.14) 36%, rgba(6, 9, 19, 0) 72%)",
        }}
      />

      {/* Top-right amethyst & indigo aurora */}
      <div
        className="absolute -top-[14%] -right-[10%] h-[66vh] w-[58vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 65% 32%, rgba(168, 85, 247, 0.25) 0%, rgba(99, 102, 241, 0.15) 38%, rgba(6, 9, 19, 0) 72%)",
        }}
      />

      {/* Center-bottom vivid indigo/teal glow directly behind the floating GlassTabBar dock */}
      <div
        className="absolute -bottom-[22%] left-[18%] h-[58vh] w-[64vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 65%, rgba(99, 102, 241, 0.28) 0%, rgba(14, 165, 233, 0.14) 42%, rgba(6, 9, 19, 0) 74%)",
        }}
      />

      {/* Subtle emerald accent bottom-left */}
      <div
        className="absolute -bottom-[14%] -left-[8%] h-[46vh] w-[42vw]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 35% 65%, rgba(16, 185, 129, 0.15) 0%, rgba(6, 9, 19, 0) 68%)",
        }}
      />

      {/* Fine inline SVG dot lattice — crisp subtle refraction detail under lenses */}
      <svg
        className="absolute inset-0 h-full w-full opacity-[0.14]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="nx-glass-grid"
            width="36"
            height="36"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1.5" cy="1.5" r="1" fill="#94a3b8" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#nx-glass-grid)" />
      </svg>
    </div>
  );
};
