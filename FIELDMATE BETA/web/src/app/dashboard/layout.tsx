import React from 'react';
import ClientLayout from '../ClientLayout';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClientLayout>
      {/* Add shared dashboard navigation or sidebar here later */}
      <main>
        {children}
      </main>
    </ClientLayout>
  );
}
