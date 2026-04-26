"use client"

import React, { useState, useEffect } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import { Copy, CheckCircle2, Loader2, Link as LinkIcon } from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/Dialog"
import { Button } from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import { apiPost } from "@/lib/api-client"
import { getUser, AuthUser } from "@/lib/auth"

const inviteSchema = z.object({
  email: z.string().email("Debe ser un email válido."),
  role: z.enum(["SUPER_ADMIN", "OWNER", "ADMIN", "SITE_ADMIN", "EMPLOYEE"], {
    errorMap: () => ({ message: "Selecciona un rol válido." })
  }),
})

type InviteFormValues = z.infer<typeof inviteSchema>

// Hierarchy map for UI filtering
const ALLOWED_ROLES: Record<string, string[]> = {
  SUPER_ADMIN: ["OWNER"],
  OWNER: ["ADMIN", "SITE_ADMIN", "EMPLOYEE"],
  ADMIN: ["SITE_ADMIN", "EMPLOYEE"],
  SITE_ADMIN: [],
  EMPLOYEE: [],
}

export function InviteUserModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [magicLink, setMagicLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [globalError, setGlobalError] = useState<string | null>(null)

  useEffect(() => {
    setUser(getUser())
  }, [open])

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
  })

  // Reset state when closing
  useEffect(() => {
    if (!open) {
      setTimeout(() => {
        setMagicLink(null)
        setCopied(false)
        setGlobalError(null)
        reset()
      }, 300)
    }
  }, [open, reset])

  const availableRoles = user ? ALLOWED_ROLES[user.role] || [] : []

  const onSubmit = async (data: InviteFormValues) => {
    setGlobalError(null)
    try {
      // For beta VM testing, the backend will return the magic link
      const response = await apiPost<{ magicLink: string }>("/invitations", data)
      setMagicLink(response.magicLink)
    } catch (error: any) {
      setGlobalError(error.response?.data?.message || "Ocurrió un error al enviar la invitación.")
    }
  }

  const handleCopy = () => {
    if (magicLink) {
      navigator.clipboard.writeText(magicLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invitar al Equipo</DialogTitle>
          <DialogDescription>
            Genera un enlace de acceso seguro de 48 horas para sumar miembros a tu compañía.
          </DialogDescription>
        </DialogHeader>

        {magicLink ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg border border-primary/20 bg-primary/10 p-4">
              <h4 className="mb-2 text-sm font-semibold text-primary flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" />
                ¡Enlace generado exitosamente!
              </h4>
              <p className="text-sm text-zinc-300 mb-4">
                Comparte este enlace mágico de único uso con tu invitado.
              </p>
              
              <div className="flex items-center gap-2">
                <div className="flex-1 overflow-x-auto rounded-md bg-black px-3 py-2 text-xs font-mono text-zinc-400 border border-zinc-800 scrollbar-hide">
                  {magicLink}
                </div>
                <Button variant="secondary" size="icon" onClick={handleCopy} className="shrink-0">
                  {copied ? <CheckCircle2 className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <Button className="w-full" variant="outline" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4">
            {globalError && (
              <div className="rounded border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
                {globalError}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="email">Email Corporativo</Label>
              <Input
                id="email"
                placeholder="nombre@empresa.ca"
                disabled={isSubmitting}
                className={errors.email ? "border-destructive" : ""}
                {...register("email")}
              />
              {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="role">Nivel de Acceso (Rol)</Label>
              <select
                id="role"
                disabled={isSubmitting}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                {...register("role")}
              >
                <option value="">Selecciona un rol...</option>
                {availableRoles.map(r => (
                  <option key={r} value={r}>
                    {r.replace("_", " ")}
                  </option>
                ))}
              </select>
              {errors.role && <p className="text-xs text-destructive">{errors.role.message}</p>}
            </div>

            <Button type="submit" className="w-full mt-2" disabled={isSubmitting || availableRoles.length === 0}>
              {isSubmitting ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Generando Enlace...</>
              ) : (
                <><LinkIcon className="mr-2 h-4 w-4" /> Crear Invitación</>
              )}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
