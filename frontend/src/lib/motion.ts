import React from "react";
import { MotionConfig } from "framer-motion";

export const snappySpring = { type: "spring", stiffness: 420, damping: 32 } as const;
export const bouncySpring = { type: "spring", stiffness: 350, damping: 20 } as const;
export const dataEase = [0.22, 1, 0.36, 1] as const;
export const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

export function AppMotionProvider({ children }: { children: React.ReactNode }) {
  return React.createElement(MotionConfig, { reducedMotion: "user" }, children);
}

