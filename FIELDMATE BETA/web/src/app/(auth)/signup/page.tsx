"use client"

import React, { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import * as z from "zod"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { motion, AnimatePresence } from "framer-motion"
import { Loader2, UserPlus } from "lucide-react"

import { Button } from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import { GlassCard } from "@/components/ui/GlassCard"
import { apiPost } from "@/lib/api-client"
import { saveSession } from "@/lib/auth"
import { LoginResponse } from "@/types/api"

const signupSchema = z.object({
  companyName: z.string().min(2, "Company name must be at least 2 characters."),
  firstName: z.string().min(2, "First name is required."),
  lastName: z.string().min(2, "Last name is required."),
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
})

type SignupFormValues = z.infer<typeof signupSchema>

export default function SignupPage() {
  const router = useRouter()
  const [globalError, setGlobalError] = useState<string | null>(null)
  
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
  })

  const onSubmit = async (data: SignupFormValues) => {
    setGlobalError(null)
    try {
      // Assuming a /auth/signup endpoint exists that returns a token just like login
      const response = await apiPost<LoginResponse>("/auth/signup", data)
      saveSession(response.token, response.user)
      
      router.push("/dashboard")
      router.refresh()
    } catch (error: any) {
      if (error.response?.data?.message) {
        setGlobalError(error.response.data.message)
      } else {
        setGlobalError("Registration failed. Please verify your details or try again later.")
      }
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-2 text-center lg:text-left">
        <h2 className="text-3xl font-semibold tracking-tight">Crear Cuenta</h2>
        <p className="text-sm text-muted-foreground">
          Inicia tu prueba gratuita. Sin tarjeta de crédito.
        </p>
      </div>

      <GlassCard className="p-6">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="companyName">Nombre de la Empresa</Label>
            <Input
              id="companyName"
              placeholder="Ej: Maple Construction Ltd."
              disabled={isSubmitting}
              className={errors.companyName ? "border-destructive focus-visible:ring-destructive" : ""}
              {...register("companyName")}
            />
            <AnimatePresence>
              {errors.companyName && (
                <motion.p
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-[0.8rem] font-medium text-destructive"
                >
                  {errors.companyName.message}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="firstName">Nombre</Label>
              <Input
                id="firstName"
                placeholder="James"
                disabled={isSubmitting}
                className={errors.firstName ? "border-destructive focus-visible:ring-destructive" : ""}
                {...register("firstName")}
              />
              <AnimatePresence>
                {errors.firstName && (
                  <motion.p
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="text-[0.8rem] font-medium text-destructive"
                  >
                    {errors.firstName.message}
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName">Apellido</Label>
              <Input
                id="lastName"
                placeholder="Hartfield"
                disabled={isSubmitting}
                className={errors.lastName ? "border-destructive focus-visible:ring-destructive" : ""}
                {...register("lastName")}
              />
              <AnimatePresence>
                {errors.lastName && (
                  <motion.p
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="text-[0.8rem] font-medium text-destructive"
                  >
                    {errors.lastName.message}
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email de Trabajo</Label>
            <Input
              id="email"
              type="email"
              placeholder="owner@mapleconstruction.ca"
              autoComplete="email"
              disabled={isSubmitting}
              className={errors.email ? "border-destructive focus-visible:ring-destructive" : ""}
              {...register("email")}
            />
            <AnimatePresence>
              {errors.email && (
                <motion.p
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-[0.8rem] font-medium text-destructive"
                >
                  {errors.email.message}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Contraseña</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              disabled={isSubmitting}
              className={errors.password ? "border-destructive focus-visible:ring-destructive" : ""}
              {...register("password")}
            />
            <AnimatePresence>
              {errors.password && (
                <motion.p
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-[0.8rem] font-medium text-destructive"
                >
                  {errors.password.message}
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence>
            {globalError && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-destructive/10 text-destructive text-sm font-medium p-3 rounded-md border border-destructive/20"
              >
                {globalError}
              </motion.div>
            )}
          </AnimatePresence>

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Registrando...
              </>
            ) : (
              <>
                Comenzar <UserPlus className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>
      </GlassCard>

      <p className="px-8 text-center text-sm text-muted-foreground">
        ¿Ya tienes cuenta?{" "}
        <Link
          href="/login"
          className="hover:text-primary underline underline-offset-4"
        >
          Inicia Sesión
        </Link>
      </p>
    </motion.div>
  )
}
