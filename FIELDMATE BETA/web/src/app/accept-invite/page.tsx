import React from "react"
import AcceptInviteClient from "./AcceptInviteClient"
import { GlassCard } from "@/components/ui/GlassCard"
import { AlertCircle } from "lucide-react"

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4100/api/v1"

async function verifyToken(token: string) {
  try {
    const res = await fetch(`${API_BASE}/invitations/verify?token=${token}`, {
      cache: "no-store",
    })
    const json = await res.json()
    if (!res.ok || !json.success) {
      return { success: false, message: json.message || "Enlace inválido." }
    }
    return { success: true, data: json.data } // contains email and role
  } catch (err) {
    return { success: false, message: "No se pudo conectar al servidor." }
  }
}

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const token = (await searchParams).token

  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black p-4">
        <GlassCard className="p-8 text-center max-w-md w-full">
          <AlertCircle className="mx-auto h-12 w-12 text-destructive mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Enlace Inválido</h2>
          <p className="text-zinc-400 text-sm">
            No se proporcionó un token de invitación. Por favor, revisa el enlace que te enviaron.
          </p>
        </GlassCard>
      </div>
    )
  }

  const result = await verifyToken(token)

  return (
    <div className="flex min-h-screen bg-black">
      {/* LEFT PANEL - Branding */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-zinc-950 p-12 lg:flex border-r border-white/5">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-blue-900/20 via-black to-black opacity-80" />
        
        <div className="relative z-10">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded bg-primary flex items-center justify-center">
              <span className="font-bold text-white text-xl">F</span>
            </div>
            <span className="text-xl font-bold tracking-tight text-white">Fieldmate Beta 1</span>
          </div>
        </div>

        <div className="relative z-10 max-w-lg">
          <h1 className="text-4xl font-semibold tracking-tight text-white mb-6">
            Bienvenido al equipo.
          </h1>
          <p className="text-lg text-zinc-400">
            Completa tu perfil para acceder a la plataforma, registrar tus ingresos y mantener tu información de emergencia actualizada.
          </p>
        </div>
      </div>

      {/* RIGHT PANEL - Onboarding Form */}
      <div className="flex w-full flex-col items-center justify-center lg:w-1/2 p-8 relative overflow-y-auto">
        <div className="w-full max-w-md py-12">
          {!result.success ? (
            <GlassCard className="p-8 text-center border-destructive/20 bg-destructive/5">
              <AlertCircle className="mx-auto h-12 w-12 text-destructive mb-4" />
              <h2 className="text-xl font-bold text-white mb-2">Invitación Expirada</h2>
              <p className="text-zinc-400 text-sm mb-6">{result.message}</p>
              <p className="text-xs text-zinc-500">Contacta a tu administrador para recibir un nuevo enlace.</p>
            </GlassCard>
          ) : (
            <AcceptInviteClient token={token} email={result.data.email} role={result.data.role} />
          )}
        </div>
      </div>
    </div>
  )
}
