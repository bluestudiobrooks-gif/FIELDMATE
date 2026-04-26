"use client";

// ============================================================
// FIELDMATE BETA 1 — Owner Dashboard Client (Pro Max)
// Hydrates initial server data, listens to WebSocket events
// to update state in real-time (check-ins, outs).
// ============================================================

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Users, Clock, DollarSign, TrendingUp, TrendingDown, ArrowUpRight } from 'lucide-react';
import { OwnerDashboardData, ActiveEmployee } from '@/types/api';
import {
  useOnCheckIn,
  useOnCheckOut,
  useSocket,
} from '@/context/WebSocketProvider';
import LiveTVPlayer from '@/components/LiveTVPlayer';
import { GlassCard } from '@/components/ui/GlassCard';
import PayrollAreaChart from '@/components/charts/PayrollChart';

interface Props {
  initialData: OwnerDashboardData;
}

export default function OwnerDashboardClient({ initialData }: Props) {
  const { connected } = useSocket();
  const [data, setData] = useState<OwnerDashboardData>(initialData);

  // ── WebSocket Real-time Updates ─────────────────────────────
  useOnCheckIn((payload) => {
    setData((prev) => {
      if (prev.activeToday.find((e) => e.userId === payload.employeeId)) return prev;

      const newEmployee: ActiveEmployee = {
        userId: payload.employeeId,
        projectId: payload.projectId,
        timestamp: payload.timestamp,
        distanceMeters: payload.distanceMeters,
        user: {
          employeeId: payload.employeeId,
          firstName: payload.employeeName.split(' ')[0] || '',
          lastName: payload.employeeName.split(' ')[1] || '',
        },
        project: {
          name: payload.projectName,
          code: 'UNK',
        },
      };

      return {
        ...prev,
        overview: {
          ...prev.overview,
          activeEmployeesToday: prev.overview.activeEmployeesToday + 1,
        },
        activeToday: [newEmployee, ...prev.activeToday],
      };
    });
  });

  useOnCheckOut((payload) => {
    setData((prev) => ({
      ...prev,
      overview: {
        ...prev.overview,
        activeEmployeesToday: Math.max(0, prev.overview.activeEmployeesToday - 1),
      },
      activeToday: prev.activeToday.filter((e) => e.userId !== payload.employeeId),
    }));
  });

  // Calculate mock budget consumed for the KPI card
  const activeProject = data.projects[0];
  const budgetConsumedPercent = activeProject 
    ? Math.round((parseFloat(activeProject.budgetSpent as any) / parseFloat(activeProject.budgetTotal as any)) * 100) 
    : 0;

  // ── Render ──────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-black text-white p-4 md:p-8 font-sans">
      
      {/* ── Header ── */}
      <header className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">{data.company}</h1>
          <div className="flex items-center gap-3 mt-2 text-sm">
            <span className="flex items-center gap-1.5 text-zinc-400">
              <span className={`h-2 w-2 rounded-full ${connected ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' : 'bg-red-500'} animate-pulse`} />
              {connected ? 'Sistema En Línea' : 'Desconectado'}
            </span>
            <span className="text-zinc-600">|</span>
            <span className="text-zinc-400">
              Almacenamiento: {data.storage.percentUsed}%
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button className="bg-white/5 hover:bg-white/10 text-white border border-white/10 px-4 py-2 rounded-lg text-sm font-medium transition-colors">
            Generar Reporte
          </button>
        </div>
      </header>

      {/* ── Bento Box Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6 auto-rows-[minmax(180px,auto)]">
        
        {/* KPI: Empleados Activos */}
        <motion.div whileHover={{ y: -4 }} transition={{ type: 'spring', stiffness: 300 }}>
          <GlassCard className="h-full p-6 flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <Users size={64} />
            </div>
            <div>
              <p className="text-sm font-medium text-zinc-400">Empleados Activos Hoy</p>
              <h3 className="text-4xl font-bold text-white mt-2">{data.overview.activeEmployeesToday}</h3>
            </div>
            <div className="flex items-center gap-2 text-sm text-emerald-400 mt-4">
              <TrendingUp size={16} />
              <span>+12% vs ayer</span>
            </div>
          </GlassCard>
        </motion.div>

        {/* KPI: Horas Acumuladas */}
        <motion.div whileHover={{ y: -4 }} transition={{ type: 'spring', stiffness: 300 }}>
          <GlassCard className="h-full p-6 flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <Clock size={64} />
            </div>
            <div>
              <p className="text-sm font-medium text-zinc-400">Horas Acumuladas (Semana)</p>
              <h3 className="text-4xl font-bold text-white mt-2">{data.overview.weeklyHoursTotal.toFixed(1)} <span className="text-xl text-zinc-500">hrs</span></h3>
            </div>
            <div className="flex items-center gap-2 text-sm text-emerald-400 mt-4">
              <TrendingUp size={16} />
              <span>A tiempo</span>
            </div>
          </GlassCard>
        </motion.div>

        {/* KPI: Presupuesto Consumido */}
        <motion.div whileHover={{ y: -4 }} transition={{ type: 'spring', stiffness: 300 }}>
          <GlassCard className="h-full p-6 flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <DollarSign size={64} />
            </div>
            <div>
              <p className="text-sm font-medium text-zinc-400">Presupuesto Ejecutado</p>
              <h3 className="text-4xl font-bold text-white mt-2">{budgetConsumedPercent}%</h3>
            </div>
            <div className="w-full bg-zinc-800 rounded-full h-1.5 mt-4">
              <div className="bg-primary h-1.5 rounded-full" style={{ width: `${budgetConsumedPercent}%` }} />
            </div>
          </GlassCard>
        </motion.div>

        {/* Live Site TV (Hero Span) */}
        <div className="md:col-span-3 lg:col-span-2 lg:row-span-2 h-[400px] lg:h-auto">
          <GlassCard className="h-full p-1 flex flex-col overflow-hidden relative">
            {/* Live Indicator Overlay */}
            <div className="absolute top-4 left-4 z-20 flex items-center gap-2 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-xs font-bold text-white tracking-widest uppercase">Live TV</span>
            </div>
            <div className="absolute top-4 right-4 z-20 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
              <span className="text-xs font-medium text-zinc-300 truncate max-w-[150px] inline-block">
                {activeProject?.name || "Sin proyectos"}
              </span>
            </div>
            
            <div className="flex-1 rounded-xl overflow-hidden bg-zinc-950 relative w-full h-full">
              {activeProject ? (
                <LiveTVPlayer
                  ownerId={activeProject.ownerId}
                  projectId={activeProject.id}
                  projectName={activeProject.name}
                  initialVideoName={data.liveSiteTv.find((v) => v.projectId === activeProject.id)?.title || null}
                />
              ) : (
                <div className="flex items-center justify-center h-full text-zinc-600">No hay cámaras activas</div>
              )}
            </div>
          </GlassCard>
        </div>

        {/* Gráfico Financiero (Recharts) */}
        <div className="md:col-span-3 lg:col-span-2 lg:row-span-1 min-h-[280px]">
          <GlassCard className="h-full p-6 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">Nómina vs Horas Registradas</h3>
              <button className="text-zinc-400 hover:text-white transition-colors">
                <ArrowUpRight size={16} />
              </button>
            </div>
            <div className="flex-1 w-full relative">
              <PayrollAreaChart 
                weeklyHoursByEmployee={data.overview.weeklyHoursByEmployee} 
                employees={data.overview.topEmployees as any} 
              />
            </div>
          </GlassCard>
        </div>

        {/* Tabla: Plantilla en Obra */}
        <div className="md:col-span-3 lg:col-span-2 lg:row-span-1">
          <GlassCard className="h-full p-0 overflow-hidden flex flex-col">
            <div className="p-6 pb-4 border-b border-white/5 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Plantilla en Obra</h3>
              <span className="text-xs text-zinc-500 bg-white/5 px-2 py-1 rounded-md">{data.activeToday.length} check-ins</span>
            </div>
            
            <div className="overflow-y-auto max-h-[240px] scrollbar-hide">
              {data.activeToday.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500">
                  Nadie ha ingresado a la obra aún.
                </div>
              ) : (
                <ul className="divide-y divide-white/5">
                  <AnimatePresence>
                    {data.activeToday.map((emp) => (
                      <motion.li 
                        key={emp.userId}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 10 }}
                        className="p-4 hover:bg-white/[0.02] transition-colors flex items-center justify-between group"
                      >
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-gradient-to-br from-primary/20 to-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold shadow-inner">
                            {emp.user.firstName[0]}{emp.user.lastName[0]}
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white group-hover:text-primary transition-colors">
                              {emp.user.firstName} {emp.user.lastName}
                            </p>
                            <p className="text-xs text-zinc-500 flex items-center gap-1.5 mt-0.5">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.5)]" />
                              {emp.project.name}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-sm text-zinc-300 font-mono">
                            {new Date(emp.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                          <p className="text-xs text-zinc-600 mt-0.5">Entrada</p>
                        </div>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </div>
          </GlassCard>
        </div>

      </div>
    </div>
  );
}
