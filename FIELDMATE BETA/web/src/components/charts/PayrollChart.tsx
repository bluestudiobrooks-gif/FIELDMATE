"use client"

import React, { useMemo } from "react"
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts"
import { motion } from "framer-motion"

interface PayrollChartProps {
  weeklyHoursByEmployee: Record<string, number>
  employees: Array<{ userId: string; user: { firstName: string; lastName: string } }>
  hourlyRate?: number
}

// Custom Tooltip
const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-lg border border-white/10 bg-[#0d0d0d] p-3 shadow-xl">
        <p className="text-xs font-semibold text-zinc-300 mb-2">{label}</p>
        {payload.map((p: any) => (
          <p key={p.name} className="text-xs" style={{ color: p.color }}>
            {p.name}: <span className="font-bold">{p.value}</span>
          </p>
        ))}
      </div>
    )
  }
  return null
}

export default function PayrollAreaChart({ weeklyHoursByEmployee, employees, hourlyRate = 35 }: PayrollChartProps) {
  const chartData = useMemo(() => {
    return employees.slice(0, 7).map((emp) => {
      const hours = weeklyHoursByEmployee[emp.userId] ?? 0
      const cost = Math.round(hours * hourlyRate)
      const name = `${emp.user.firstName[0]}. ${emp.user.lastName.slice(0, 8)}`
      return { name, hours: parseFloat(hours.toFixed(1)), cost }
    })
  }, [weeklyHoursByEmployee, employees, hourlyRate])

  if (chartData.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center">
        <p className="text-sm text-zinc-600">No hay horas registradas esta semana.</p>
      </div>
    )
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
        <defs>
          <linearGradient id="hoursGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.9} />
            <stop offset="100%" stopColor="#1d4ed8" stopOpacity={0.6} />
          </linearGradient>
          <linearGradient id="costGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.9} />
            <stop offset="100%" stopColor="#6d28d9" stopOpacity={0.6} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
        <XAxis
          dataKey="name"
          tick={{ fill: "#6b7280", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          yAxisId="left"
          tick={{ fill: "#6b7280", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          yAxisId="right"
          orientation="right"
          tick={{ fill: "#6b7280", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v) => `$${v}`}
        />
        <Tooltip content={<CustomTooltip />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
        <Bar yAxisId="left" dataKey="hours" name="Horas" fill="url(#hoursGrad)" radius={[4, 4, 0, 0]} maxBarSize={32} />
        <Bar yAxisId="right" dataKey="cost" name="Costo Est. (CAD)" fill="url(#costGrad)" radius={[4, 4, 0, 0]} maxBarSize={32} />
      </BarChart>
    </ResponsiveContainer>
  )
}

// ── Supplemental: weekly trend chart ──────────────────────────

const DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]

interface WeeklyAreaChartProps {
  checkinsThisWeek: number
}

export function WeeklyActivityChart({ checkinsThisWeek }: WeeklyAreaChartProps) {
  // Simulate a realistic distribution (real data would come from backend)
  const data = useMemo(() => {
    const total = checkinsThisWeek || 12
    return DAYS.map((day, i) => ({
      day,
      checkins: i < 5 ? Math.round((total / 5) * (0.7 + Math.random() * 0.6)) : Math.round((total / 5) * 0.2),
    }))
  }, [checkinsThisWeek])

  return (
    <ResponsiveContainer width="100%" height={120}>
      <AreaChart data={data} margin={{ top: 0, right: 0, left: -30, bottom: 0 }}>
        <defs>
          <linearGradient id="activityGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
            <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#111827" />
        <XAxis dataKey="day" tick={{ fill: "#4b5563", fontSize: 10 }} axisLine={false} tickLine={false} />
        <Tooltip content={<CustomTooltip />} />
        <Area
          type="monotone"
          dataKey="checkins"
          name="Check-ins"
          stroke="#3b82f6"
          strokeWidth={2}
          fill="url(#activityGrad)"
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}
