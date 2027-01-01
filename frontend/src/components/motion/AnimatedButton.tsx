import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2, type LucideIcon } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const theme = { primary: "button-dark", secondary: "button-light", ghost: "button-ghost", danger: "button-danger" };

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: LucideIcon;
}

export const AnimatedButton = forwardRef<HTMLButtonElement, ButtonProps>(
  function AnimatedButton({ variant = "primary", loading, icon: Icon, children, className = "", disabled, "aria-busy": ariaBusy, ...props }, ref) {
    return <button {...props} ref={ref} data-button-variant={variant} className={`button ${theme[variant]} ${className}`}
      disabled={loading || disabled} aria-busy={loading || ariaBusy}>
      {loading ? <Loader2 className="button-loader" size={16} aria-hidden="true" />
        : Icon && <Icon className="button-icon" size={16} aria-hidden="true" />}
      {children}
    </button>;
  }
);
