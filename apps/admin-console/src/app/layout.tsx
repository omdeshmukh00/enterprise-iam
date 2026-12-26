import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'EnterpriseIAM — Platform Super-Admin Console',
  description:
    'Restricted Super-Admin console for Dual-Database health, global organizations, OAuth clients, users, and audit logs.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
