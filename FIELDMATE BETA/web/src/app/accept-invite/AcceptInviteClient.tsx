"use client"

import React, { useState } from "react"
import { useRouter } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"
import { Loader2, Camera, CheckCircle2, AlertCircle } from "lucide-react"

import { Button } from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import { GlassCard } from "@/components/ui/GlassCard"
import { saveSession } from "@/lib/auth"

export default function AcceptInviteClient({ token, email, role }: { token: string; email: string; role: string }) {
  const router = useRouter()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [globalError, setGlobalError] = useState<string | null>(null)
  
  // Basic states for form (could use react-hook-form, but doing native for multipart simplicity)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [password, setPassword] = useState("")
  const [emergencyName, setEmergencyName] = useState("")
  const [emergencyPhone, setEmergencyPhone] = useState("")
  const [emergencyRelation, setEmergencyRelation] = useState("")
  const [photo, setPhoto] = useState<File | null>(null)

  // Password strength visualizer (Basic)
  const getPasswordStrength = () => {
    if (password.length === 0) return 0
    if (password.length < 8) return 1
    if (password.match(/[A-Z]/) && password.match(/[0-9]/)) return 3
    return 2
  }
  const strength = getPasswordStrength()

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0]
      if (file.size > 5 * 1024 * 1024) {
        setGlobalError("La foto no debe superar los 5MB.")
        return
      }
      setPhoto(file)
      setGlobalError(null)
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setGlobalError(null)

    if (password.length < 8) {
      setGlobalError("La contraseña debe tener al menos 8 caracteres.")
      return
    }

    setIsSubmitting(true)
    
    // Use FormData for multipart/form-data upload
    const formData = new FormData()
    formData.append("token", token)
    formData.append("firstName", firstName)
    formData.append("lastName", lastName)
    formData.append("password", password)
    formData.append("emergencyName", emergencyName)
    formData.append("emergencyPhone", emergencyPhone)
    formData.append("emergencyRelation", emergencyRelation)
    if (photo) {
      formData.append("photo", photo)
    }

    try {
      const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4100/api/v1"
      const res = await fetch(`${API_BASE}/invitations/accept`, {
        method: "POST",
        body: formData,
      })
      
      const json = await res.json()
      
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Error al completar el registro.")
      }

      // Automatically log in the user
      saveSession(json.data.token, json.data.user)
      
      router.push("/dashboard")
      router.refresh()
    } catch (err: any) {
      setGlobalError(err.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-2xl font-bold tracking-tight">Completar Perfil</h2>
        <p className="text-sm text-zinc-400">
          Estás siendo invitado como <strong className="text-white">{role.replace("_", " ")}</strong>.
        </p>
        <p className="text-xs text-primary mt-1">{email}</p>
      </div>

      <GlassCard className="p-6">
        <form onSubmit={onSubmit} className="space-y-6">
          
          {/* Profile Photo Upload */}
          <div className="flex items-center gap-4">
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 border border-zinc-700">
              {photo ? (
                <img src={URL.createObjectURL(photo)} alt="Profile Preview" className="h-full w-full object-cover" />
              ) : (
                <Camera className="h-6 w-6 text-zinc-500" />
              )}
            </div>
            <div className="flex-1">
              <Label htmlFor="photo" className="cursor-pointer text-sm font-medium text-primary hover:underline">
                {photo ? "Cambiar foto" : "Subir foto de perfil (Obligatorio en terreno)"}
              </Label>
              <input id="photo" type="file" accept="image/*" className="hidden" onChange={handlePhotoChange} />
              <p className="text-xs text-zinc-500 mt-1">Máx 5MB. Formato JPG, PNG.</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="firstName">Nombre</Label>
              <Input id="firstName" required value={firstName} onChange={e => setFirstName(e.target.value)} disabled={isSubmitting} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">Apellido</Label>
              <Input id="lastName" required value={lastName} onChange={e => setLastName(e.target.value)} disabled={isSubmitting} />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Crea una contraseña</Label>
            <Input id="password" type="password" required value={password} onChange={e => setPassword(e.target.value)} disabled={isSubmitting} />
            {/* Strength indicator */}
            <div className="flex gap-1 h-1.5 mt-2">
              {[1, 2, 3].map((level) => (
                <div 
                  key={level} 
                  className={`flex-1 rounded-full ${strength >= level ? (strength === 3 ? "bg-green-500" : strength === 2 ? "bg-yellow-500" : "bg-red-500") : "bg-zinc-800"}`} 
                />
              ))}
            </div>
            <p className="text-xs text-zinc-500">Mínimo 8 caracteres, al menos una mayúscula y un número.</p>
          </div>

          <hr className="border-white/10" />

          <div className="space-y-4">
            <h3 className="text-sm font-medium text-white flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-orange-500" />
              Contacto de Emergencia
            </h3>
            
            <div className="space-y-2">
              <Label htmlFor="emergencyName">Nombre del Contacto</Label>
              <Input id="emergencyName" required value={emergencyName} onChange={e => setEmergencyName(e.target.value)} disabled={isSubmitting} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="emergencyPhone">Teléfono</Label>
                <Input id="emergencyPhone" required value={emergencyPhone} onChange={e => setEmergencyPhone(e.target.value)} disabled={isSubmitting} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="emergencyRelation">Parentesco</Label>
                <Input id="emergencyRelation" placeholder="Ej: Esposa, Padre" required value={emergencyRelation} onChange={e => setEmergencyRelation(e.target.value)} disabled={isSubmitting} />
              </div>
            </div>
          </div>

          <AnimatePresence>
            {globalError && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="text-sm font-medium text-destructive bg-destructive/10 p-3 rounded border border-destructive/20"
              >
                {globalError}
              </motion.div>
            )}
          </AnimatePresence>

          <Button type="submit" className="w-full" disabled={isSubmitting || password.length < 8}>
            {isSubmitting ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Procesando...</>
            ) : (
              <><CheckCircle2 className="mr-2 h-4 w-4" /> Unirme a Fieldmate</>
            )}
          </Button>

        </form>
      </GlassCard>
    </motion.div>
  )
}
