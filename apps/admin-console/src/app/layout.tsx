import type { Metadata } from 'next';
import '@identityhub/ui/src/tokens.css';
import './globals.css';
import { ToastProvider } from '@identityhub/ui';

export const metadata: Metadata = {
  title: 'IdentityHub — Administrative Console',
  description:
    'Platform governance for users, organizations, applications, security telemetry, and dual-database resilience.',
  icons: {
    icon: '/brand/identityhub-icon.png',
    apple: '/brand/identityhub-icon.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F6F6F6] text-[#18181B] font-sans antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
