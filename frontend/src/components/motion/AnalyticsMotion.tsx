import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { snappySpring, bouncySpring, dataEase, staggerContainer } from "../../lib/motion";
import { Sparkles, X, TrendingUp } from "lucide-react";

export function AnimatedMetric({
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}) {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    let startTime: number;
    const startVal = displayValue;
    const endVal = value;
    const duration = 600;

    const step = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      // easeOutExpo
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setDisplayValue(startVal + (endVal - startVal) * ease);
      if (progress < 1) {
        requestAnimationFrame(step);
      }
    };
    const req = requestAnimationFrame(step);
    return () => cancelAnimationFrame(req);
  }, [value]);

  const formatted = displayValue.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <motion.span
      className="tabular-nums font-semibold tracking-tight inline-block"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={snappySpring}
    >
      {prefix}
      {formatted}
      {suffix}
    </motion.span>
  );
}

export function InsightBanner({
  title,
  detail,
  action,
  onAction,
}: {
  title: string;
  detail: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <motion.div
      className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-950/60 via-slate-900/80 to-indigo-950/60 p-5 border border-blue-500/20 shadow-xl backdrop-blur-xl mb-6"
      initial={{ opacity: 0, y: -16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.98 }}
      transition={{ duration: 0.35, ease: dataEase }}
    >
      {/* Delicate border shimmer */}
      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-blue-400/10 to-transparent pointer-events-none animate-pulse" />
      <div className="flex items-start gap-4 relative z-10">
        <div className="p-2.5 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30">
          <Sparkles className="w-5 h-5" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-semibold text-white tracking-wide">{title}</h4>
            <span className="px-2 py-0.5 text-[10px] font-medium bg-blue-500/20 text-blue-300 rounded-full border border-blue-500/30">
              AI Insight
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">{detail}</p>
        </div>
        {action && onAction && (
          <button
            onClick={onAction}
            className="px-3.5 py-1.5 text-xs font-medium rounded-xl bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
          >
            {action}
          </button>
        )}
      </div>
    </motion.div>
  );
}

export function FilterChip({
  label,
  onRemove,
  active = false,
  onClick,
}: {
  label: string;
  onRemove?: () => void;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.8, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.8, y: -4 }}
      transition={bouncySpring}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors border ${
        active
          ? "bg-blue-600/30 text-blue-200 border-blue-500/40 shadow-md shadow-blue-500/10"
          : "bg-slate-800/80 text-slate-300 border-white/10 hover:bg-slate-800 hover:text-white"
      }`}
    >
      <span>{label}</span>
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="p-0.5 rounded-full hover:bg-white/20 text-slate-400 hover:text-white transition-colors"
          aria-label={`Remove filter ${label}`}
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </motion.div>
  );
}

export function WidgetCard({
  children,
  className = "",
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: dataEase }}
      whileHover={{ y: -2, transition: { duration: 0.2 } }}
      className={`relative rounded-2xl bg-slate-900/60 border border-white/10 backdrop-blur-xl p-5 shadow-xl shadow-black/20 overflow-hidden group ${className}`}
    >
      {/* Specular border highlight on hover */}
      <div className="absolute inset-0 rounded-2xl bg-gradient-to-b from-white/10 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
      {children}
    </motion.div>
  );
}
