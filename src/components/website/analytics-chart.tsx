"use client";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

interface DailyPoint {
  date: string;
  pageviews: number;
  sessions: number;
}

export function AnalyticsChart({ data }: { data: DailyPoint[] }) {
  const formatted = data.map((d) => ({
    ...d,
    label: new Date(d.date + "T00:00:00Z").toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    }),
  }));

  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={formatted} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id="pv" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#a200ff" stopOpacity={0.3} />
            <stop offset="95%" stopColor="#a200ff" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="ss" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#a200ff" stopOpacity={0.25} />
            <stop offset="95%" stopColor="#a200ff" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#2a2140" />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#8d84a6" }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 11, fill: "#8d84a6" }} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
        <Tooltip
          contentStyle={{
            borderRadius: 8,
            border: "1px solid #2a2140",
            background: "#0d0916",
            color: "#f5f3fa",
            fontSize: 12,
            boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
          }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area
          type="monotone"
          dataKey="pageviews"
          name="Pageviews"
          stroke="#a200ff"
          fill="url(#pv)"
          strokeWidth={2}
        />
        <Area
          type="monotone"
          dataKey="sessions"
          name="Sessions"
          stroke="#b654ff"
          fill="url(#ss)"
          strokeWidth={2}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
