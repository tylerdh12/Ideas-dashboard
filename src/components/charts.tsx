"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";

const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false };
const grid = <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />;
const tip = { contentStyle: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }, cursor: { fill: "var(--muted)" } };
const compact = (v: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(v);

type Series = { key: string; label: string; color: string };

export function Bars({ data, x, series, stacked, money, height = 260, layout = "horizontal" }: {
  data: Record<string, unknown>[]; x: string; series: Series[]; stacked?: boolean; money?: boolean; height?: number; layout?: "horizontal" | "vertical";
}) {
  const fmt = money ? usd : compact;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={layout} margin={{ top: 8, right: 12, left: layout === "vertical" ? 8 : -8, bottom: 0 }}>
        {grid}
        {layout === "vertical" ? (
          <>
            <XAxis type="number" {...axis} tickFormatter={fmt} />
            <YAxis type="category" dataKey={x} {...axis} width={150} />
          </>
        ) : (
          <>
            <XAxis dataKey={x} {...axis} />
            <YAxis {...axis} tickFormatter={fmt} />
          </>
        )}
        <Tooltip {...tip} formatter={(v) => fmt(Number(v))} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId={stacked ? "a" : undefined} radius={stacked ? 0 : 4} maxBarSize={48} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Trend({ data, x, series, money, height = 240 }: { data: Record<string, unknown>[]; x: string; series: Series[]; money?: boolean; height?: number }) {
  const fmt = money ? usd : compact;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
        {grid}
        <XAxis dataKey={x} {...axis} />
        <YAxis {...axis} tickFormatter={fmt} />
        <Tooltip {...tip} formatter={(v) => fmt(Number(v))} />
        {series.map((s) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} fill={s.color} fillOpacity={0.15} strokeWidth={2} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, height = 240 }: { data: { name: string; value: number; color: string }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={1} stroke="var(--card)">
          {data.map((d) => <Cell key={d.name} fill={d.color} />)}
        </Pie>
        <Tooltip {...tip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function RiskScatter({ data, height = 360 }: { data: { id: string; title: string; risk: number; value: number; color: string }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis type="number" dataKey="risk" name="Risk score" domain={[0, 100]} {...axis} label={{ value: "Risk score →", position: "insideBottomRight", offset: -4, fontSize: 11, fill: "var(--muted-foreground)" }} />
        <YAxis type="number" dataKey="value" name="Est. value" {...axis} tickFormatter={usd} />
        <ZAxis range={[60, 60]} />
        <Tooltip
          {...tip}
          content={({ payload }) => {
            const p = payload?.[0]?.payload as (typeof data)[number] | undefined;
            if (!p) return null;
            return (
              <div className="max-w-xs rounded-lg border border-border bg-card p-2 text-xs shadow">
                <div className="font-medium">{p.title}</div>
                <div className="text-muted-foreground">Risk {p.risk} · {usd(p.value)}</div>
              </div>
            );
          }}
        />
        <Scatter data={data} onClick={(d) => { const id = (d as unknown as { id?: string }).id; if (id) window.location.href = `/opportunities/${id}`; }} className="cursor-pointer">
          {data.map((d) => <Cell key={d.id} fill={d.color} />)}
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  );
}
