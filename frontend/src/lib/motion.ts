import React from "react";
import { MotionConfig } from "framer-motion";

export const snappySpring = { type: "spring", stiffness: 440, damping: 36 } as const;
export const bouncySpring = { type: "spring", stiffness: 360, damping: 27 } as const;
export const dataEase = [0.22, 1, 0.36, 1] as const;
export const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.035,
    },
  },
};

export function AppMotionProvider({ children }: { children: React.ReactNode }) {
  return React.createElement(MotionConfig, { reducedMotion: "user" }, children);
}

