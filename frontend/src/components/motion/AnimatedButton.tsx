import React from "react";
import { motion, HTMLMotionProps } from "framer-motion";
import { snappySpring } from "../../lib/motion";
import { Loader2, Check } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type AnimationVariant = "tactile" | "keycap-3d" | "shimmer" | "morph-status";
export type StatusState = "idle" | "loading" | "success";

export interface AnimatedButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  animationVariant?: AnimationVariant;
  status?: StatusState;
  loadingText?: string;
  successText?: string;
  icon?: React.ReactNode;
}

export const AnimatedButton = React.forwardRef<HTMLButtonElement, AnimatedButtonProps>(
  (
    {
      children,
      variant = "primary",
      animationVariant = "tactile",
      status = "idle",
      loadingText = "Loading...",
      successText = "Success",
      icon,
      className = "",
      disabled,
      ...props
    },
    ref
  ) => {
    let baseStyles =
      "relative inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-medium text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 overflow-hidden cursor-pointer select-none";

    let variantStyles = "";
    switch (variant) {
      case "primary":
        variantStyles =
          "bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-lg shadow-blue-600/30 border border-blue-400/20";
        break;
      case "secondary":
        variantStyles =
          "bg-slate-800/80 hover:bg-slate-800 text-slate-200 border border-white/10 shadow-md shadow-black/20 backdrop-blur-md";
        break;
      case "ghost":
        variantStyles = "bg-transparent hover:bg-white/5 text-slate-300 hover:text-white";
        break;
      case "danger":
        variantStyles =
          "bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white shadow-lg shadow-rose-600/30 border border-rose-400/20";
        break;
    }

    let motionProps: HTMLMotionProps<"button"> = {};

    if (animationVariant === "keycap-3d") {
      motionProps = {
        whileHover: { y: -2, transition: snappySpring },
        whileTap: { y: 3, boxShadow: "0px 0px 0px rgba(0,0,0,0)" },
      };
    } else if (animationVariant === "shimmer") {
      motionProps = {
        whileHover: { scale: 1.02, transition: snappySpring },
        whileTap: { scale: 0.98 },
      };
    } else {
      // tactile default
      motionProps = {
        whileHover: { y: -1, scale: 1.01, transition: snappySpring },
        whileTap: { scale: 0.96, transition: snappySpring },
      };
    }

    return (
      <motion.button
        ref={ref}
        disabled={disabled || status === "loading"}
        className={`${baseStyles} ${variantStyles} ${disabled || status === "loading" ? "opacity-60 cursor-not-allowed" : ""} ${className}`}
        {...motionProps}
        {...props}
      >
        {animationVariant === "shimmer" && (
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/15 to-transparent -translate-x-full hover:translate-x-full transition-transform duration-700 pointer-events-none" />
        )}

        {animationVariant === "morph-status" ? (
          <>
            {status === "idle" && (
              <>
                {icon}
                <span>{children}</span>
              </>
            )}
            {status === "loading" && (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{loadingText}</span>
              </>
            )}
            {status === "success" && (
              <>
                <Check className="w-4 h-4 text-emerald-400" />
                <span>{successText}</span>
              </>
            )}
          </>
        ) : (
          <>
            {icon}
            <span>{children}</span>
          </>
        )}
      </motion.button>
    );
  }
);

AnimatedButton.displayName = "AnimatedButton";
