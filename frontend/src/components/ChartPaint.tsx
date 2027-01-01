const paints = {
  primary: "var(--chart-primary)",
  accent: "var(--accent-strong)",
  blue: "#2563eb",
  sky: "#60a5fa",
  mist: "#93c5fd",
  series0: "#53836d",
  series1: "#587ca5",
  series2: "#bd9254",
  series3: "#9475a9",
  series4: "#bc6e72",
  series5: "#81928d",
};

export const analysisColors = Object.values(paints).slice(5);

export function chartPaint(name: keyof typeof paints, direction: "horizontal" | "vertical" = "vertical") {
  return `url(#atlasiq-${name}-${direction}) ${paints[name]}`;
}

export function analysisPaint(index: number) {
  return chartPaint(`series${index % analysisColors.length}` as keyof typeof paints);
}

export function ChartPaint() {
  return <svg className="chart-paint" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      {Object.entries(paints).map(([name, color]) => <g key={name}>
        <linearGradient id={`atlasiq-${name}-vertical`} x2="0%" y2="100%">
          <stop stopColor={color} /><stop offset="1" stopColor={color} stopOpacity=".56" />
        </linearGradient>
        <linearGradient id={`atlasiq-${name}-horizontal`} x2="100%" y2="0%">
          <stop stopColor={color} stopOpacity=".56" /><stop offset="1" stopColor={color} />
        </linearGradient>
      </g>)}
    </defs>
  </svg>;
}
