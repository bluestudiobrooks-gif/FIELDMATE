import React from "react";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Fieldmate | Authentication",
  description: "Sign in to Fieldmate SaaS",
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-black">
      {/* LEFT PANEL - Branding / Visual */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-zinc-950 p-12 lg:flex border-r border-white/5">
        {/* Subtle geometric gradient background */}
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
            Construyendo el futuro de la gestión en terreno.
          </h1>
          <p className="text-lg text-zinc-400">
            Una plataforma unificada para administrar obras, rastrear presupuestos y automatizar nóminas con precisión geocercada y streaming de sitio en vivo.
          </p>
        </div>
      </div>

      {/* RIGHT PANEL - Form Canvas */}
      <div className="flex w-full flex-col items-center justify-center lg:w-1/2 p-8 relative">
        {/* Mobile Logo */}
        <div className="absolute top-8 left-8 lg:hidden flex items-center gap-2">
          <div className="h-6 w-6 rounded bg-primary flex items-center justify-center">
             <span className="font-bold text-white text-sm">F</span>
          </div>
          <span className="text-lg font-bold tracking-tight text-white">Fieldmate</span>
        </div>

        <div className="w-full max-w-sm">
          {children}
        </div>
      </div>
    </div>
  );
}
